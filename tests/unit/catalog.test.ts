import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();

vi.mock("@/lib/cache", () => ({
  cachedJson: (_key: string, _ttl: number, load: () => Promise<unknown>) => load(),
  readStrings: async (keys: string[]) => keys.map(() => undefined),
  writeStrings: async () => {},
}));

vi.mock("@/lib/redis", () => ({
  redis: () => ({
    get: async (k: string) => store.get(k) ?? null,
    set: async (k: string, v: string) => void store.set(k, v),
    del: async (k: string) => void store.delete(k),
  }),
}));

vi.mock("@/lib/env", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/env")>();
  return { ...mod, env: () => ({ ...mod.env(), IGDB_CLIENT_ID: "client-id", IGDB_CLIENT_SECRET: "client-secret" }) };
});

const { searchWikidataGames, getWikidataGame, findWikidataByIgdbSlug } = await import("@/lib/games/wikidata");
const { searchIgdbGames, getIgdbGame } = await import("@/lib/games/igdb");
const { CatalogUnavailableError } = await import("@/lib/games/types");
const { fetchGitHubPreview } = await import("@/lib/forge/github");

type Handler = (url: URL, init: RequestInit | undefined) => unknown;
let handler: Handler;
const calls: Array<{ url: URL; init: RequestInit | undefined }> = [];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  store.clear();
  calls.length = 0;
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    const out = handler(url, init);
    return out instanceof Response ? out : json(out);
  });
});

afterEach(() => vi.unstubAllGlobals());

const claim = (value: unknown, rank = "normal") => ({ rank, mainsnak: { datavalue: { value } } });

const thirdStrike = {
  id: "Q5230754",
  labels: { en: { language: "mul", value: "Street Fighter III: 3rd Strike" } },
  descriptions: { en: { value: "1999 arcade fighting game" } },
  claims: {
    P31: [claim({ id: "Q7889" })],
    P400: [claim({ id: "Q10676" }), claim({ id: "Q5014725" }), claim({ id: "Q99" }, "deprecated")],
    P577: [claim({ time: "+2000-06-01T00:00:00Z" }), claim({ time: "+1999-05-12T00:00:00Z" })],
    P5794: [claim("street-fighter-iii-3rd-strike")],
  },
};
const notAGame = { id: "Q1", labels: { en: { value: "Universe" } }, claims: { P31: [claim({ id: "Q36906466" })] } };
const platformLabels = {
  Q10676: { id: "Q10676", labels: { en: { language: "mul", value: "Dreamcast" } } },
  Q5014725: { id: "Q5014725", labels: { en: { language: "en", value: "CP System III" } } },
};

function wikidata(url: URL): unknown {
  const p = url.searchParams;
  if (p.get("list") === "search") {
    return { query: { search: [{ title: "Q5230754" }, { title: "Q1" }] } };
  }
  if (p.get("props") === "labels") {
    expect(p.get("languagefallback")).toBe("1");
    return { entities: platformLabels };
  }
  return { entities: { Q5230754: thirdStrike, Q1: notAGame, Q404: { id: "Q404", missing: "" } } };
}

describe("wikidata", () => {
  it("searches video games only and maps entities", async () => {
    handler = wikidata;
    const [game, ...rest] = await searchWikidataGames('3rd strike "; haswbstatement:P31=Q5');
    expect(rest).toEqual([]);
    expect(game).toEqual({
      source: "wikidata",
      wikidataId: "Q5230754",
      igdbId: null,
      igdbSlug: "street-fighter-iii-3rd-strike",
      title: "Street Fighter III: 3rd Strike",
      description: "1999 arcade fighting game",
      platforms: ["Arcade", "Dreamcast"],
      releaseYear: 1999,
    });
    const search = calls[0]!.url.searchParams;
    expect(search.get("srsearch")).toBe("haswbstatement:P31=Q7889 3rd strike haswbstatement P31 Q5");
    expect(search.get("maxlag")).toBe("5");
  });

  it("returns null for missing items and non-games", async () => {
    handler = wikidata;
    expect(await getWikidataGame("Q404")).toBeNull();
    expect(await getWikidataGame("Q1")).toBeNull();
    expect(await getWikidataGame("not-a-qid")).toBeNull();
    expect(calls.length).toBe(2);
  });

  it("treats a 200 error body (search too busy) as unavailable", async () => {
    handler = () => ({ error: { code: "cirrussearch-too-busy-error", info: "Search is currently too busy." } });
    await expect(searchWikidataGames("melee")).rejects.toBeInstanceOf(CatalogUnavailableError);
  });

  it("finds the item linked to an IGDB slug", async () => {
    handler = (url) => {
      expect(url.searchParams.get("srsearch")).toBe("haswbstatement:P5794=street-fighter-iii-3rd-strike");
      return { query: { search: [{ title: "Q5230754" }] } };
    };
    expect(await findWikidataByIgdbSlug("street-fighter-iii-3rd-strike")).toBe("Q5230754");
    expect(await findWikidataByIgdbSlug("bad slug!")).toBeNull();
    expect(calls.length).toBe(1);
  });
});

const igdbGame = {
  id: 1234,
  name: "Street Fighter III: 3rd Strike",
  slug: "street-fighter-iii-3rd-strike",
  summary: "Arcade fighting game.",
  first_release_date: 926467200,
  platforms: [{ name: "PlayStation 2" }, { name: "Arcade" }, { abbreviation: "DC" }],
};

describe("igdb", () => {
  it("authenticates once, sends an apicalypse query and maps results", async () => {
    handler = (url, init) => {
      if (url.host === "id.twitch.tv") {
        expect(url.searchParams.get("grant_type")).toBe("client_credentials");
        return { access_token: "token-abcdefghij", expires_in: 3600 };
      }
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer token-abcdefghij");
      expect(new Headers(init?.headers).get("client-id")).toBe("client-id");
      return [igdbGame];
    };
    const [game] = await searchIgdbGames('3rd "strike"; where id > 0');
    expect(String(calls[1]!.init?.body)).toContain('search "3rd strike where id 0";');
    expect(game).toMatchObject({ source: "igdb", igdbId: 1234, wikidataId: null, platforms: ["Arcade", "PS2", "DC"], releaseYear: 1999 });

    await getIgdbGame(1234);
    expect(calls.filter((c) => c.url.host === "id.twitch.tv").length).toBe(1);
    expect(String(calls.at(-1)!.init?.body)).toContain("where id = 1234;");
  });

  it("drops a rejected token so the next call re-authenticates", async () => {
    store.set("igdb:token", "stale-token-xyz");
    handler = () => new Response("unauthorized", { status: 401 });
    await expect(getIgdbGame(1)).rejects.toThrow();
    expect(store.has("igdb:token")).toBe(false);
  });
});

describe("github preview", () => {
  it("maps repo metadata, releases and digests", async () => {
    const hex = "b".repeat(64);
    handler = (url) => {
      if (url.pathname.endsWith("/releases")) {
        return [
          { tag_name: "v1.0", draft: false, published_at: "2026-01-01T00:00:00Z", assets: [{ name: "sf3.zip", digest: `sha256:${hex}` }] },
          { tag_name: "v2.0-draft", draft: true, assets: [] },
        ];
      }
      if (url.pathname.endsWith("/readme")) return new Response("# SF3\nRev A (990608)");
      return {
        name: "sf3",
        description: "Decompilation of Street Fighter III: 3rd Strike",
        topics: ["decompilation"],
        license: { spdx_id: "NOASSERTION", name: "Other" },
        fork: true,
        parent: { html_url: "https://github.com/Upstream/SF3.git" },
        archived: false,
        default_branch: "main",
      };
    };
    const p = await fetchGitHubPreview({ host: "github.com", owner: "owner", repo: "sf3" });
    expect(p).toMatchObject({
      canonicalUrl: "https://github.com/owner/sf3",
      license: "Other",
      isOpenSource: true,
      isFork: true,
      parentUrl: "https://github.com/Upstream/SF3",
      releases: [{ tag: "v1.0", assets: [{ name: "sf3.zip", sha256: hex }] }],
      readme: "# SF3\nRev A (990608)",
    });
  });

  it("returns null for a missing repo", async () => {
    handler = () => new Response("not found", { status: 404 });
    expect(await fetchGitHubPreview({ host: "github.com", owner: "owner", repo: "gone" })).toBeNull();
  });
});
