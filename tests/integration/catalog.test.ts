import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, inArray, like, or } from "drizzle-orm";
import { accounts, games, moderationActions, projects, users, type UserRole, type VerificationTier } from "@db/schema";

vi.mock("@/lib/cache", () => ({
  cachedJson: (_key: string, _ttl: number, load: () => Promise<unknown>) => load(),
  readStrings: async (keys: string[]) => keys.map(() => undefined),
  writeStrings: async () => {},
}));

vi.mock("@/lib/env", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/env")>();
  return { ...mod, env: () => ({ ...mod.env(), IGDB_CLIENT_ID: "client-id", IGDB_CLIENT_SECRET: "client-secret" }) };
});

const { db, sql } = await import("@/lib/db");
const { redis } = await import("@/lib/redis");
const { resolveGame } = await import("@/lib/games/catalog");
const { listAdminGames } = await import("@/lib/adminQueries");
const { createGame, mergeGames, updateGame } = await import("@/lib/services/games");
const { createProject, loadActor, MutationError, publishProjectRelease } = await import("@/lib/services/mutations");
type Actor = NonNullable<Awaited<ReturnType<typeof loadActor>>>;

const run = randomBytes(3).toString("hex");
const num = parseInt(run, 16);
// Fictional catalog IDs unique to this run, far above real ones.
const QID_A = `Q9${num}01`;
const QID_B = `Q9${num}02`;
const QID_LINKED = `Q9${num}03`;
const IGDB_LINKED = 1_900_000_000 + num;
const IGDB_ONLY = 1_800_000_000 + num;
const SLUG_LINKED = `linked-game-${run}`;

const hooks = { skipRateLimit: true, onProjectChanged: async () => {} };
const userIds: string[] = [];
let submitter: Actor;
let admin: Actor;
let mod: Actor;

const claim = (value: unknown) => ({ rank: "normal", mainsnak: { datavalue: { value } } });
const entity = (id: string, title: string, igdbSlug?: string) => ({
  id,
  labels: { en: { value: title } },
  descriptions: { en: { value: "1999 arcade fighting game" } },
  claims: {
    P31: [claim({ id: "Q7889" })],
    P400: [claim({ id: "Q10676" }), claim({ id: "Q5014725" })],
    P577: [claim({ time: "+1999-05-12T00:00:00Z" })],
    ...(igdbSlug ? { P5794: [claim(igdbSlug)] } : {}),
  },
});
const ENTITIES: Record<string, unknown> = {
  [QID_A]: entity(QID_A, `Catalog Fighter ${run}`),
  [QID_B]: entity(QID_B, `Catalog Racer ${run}`),
  [QID_LINKED]: entity(QID_LINKED, `Linked Game ${run}`, SLUG_LINKED),
  Q10676: { id: "Q10676", labels: { en: { value: "Dreamcast" } } },
  Q5014725: { id: "Q5014725", labels: { en: { value: "CP System III" } } },
};
const IGDB: Record<number, unknown> = {
  [IGDB_LINKED]: { id: IGDB_LINKED, name: `Linked Game ${run}`, slug: SLUG_LINKED, platforms: [{ name: "Arcade" }] },
  [IGDB_ONLY]: { id: IGDB_ONLY, name: `IGDB Only ${run}`, slug: `igdb-only-${run}`, platforms: [{ name: "PlayStation 2" }] },
};

let fetchCount = 0;
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

beforeEach(() => {
  fetchCount = 0;
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    fetchCount++;
    const url = new URL(String(input));
    if (url.host === "www.wikidata.org") {
      const p = url.searchParams;
      if (p.get("list") === "search") {
        const linked = p.get("srsearch") === `haswbstatement:P5794=${SLUG_LINKED}`;
        return json({ query: { search: linked ? [{ title: QID_LINKED }] : [] } });
      }
      const ids = (p.get("ids") ?? "").split("|");
      return json({ entities: Object.fromEntries(ids.map((id) => [id, ENTITIES[id] ?? { id, missing: "" }])) });
    }
    if (url.host === "id.twitch.tv") return json({ access_token: "token-abcdefghij", expires_in: 3600 });
    if (url.host === "api.igdb.com") {
      const id = Number(String(init?.body).match(/where id = (\d+);/)?.[1]);
      return json(IGDB[id] ? [IGDB[id]] : []);
    }
    return new Response("unexpected", { status: 500 });
  });
});

async function makeUser(name: string, tier: VerificationTier, role: UserRole = "user", login?: string) {
  const [u] = await db()
    .insert(users)
    .values({
      username: `${name}_${run}`.slice(0, 32),
      tier,
      role,
      oauthProvider: login ? "github" : null,
      oauthProviderId: login ? `it-${name}-${run}` : null,
      oauthAccountCreatedAt: new Date(Date.now() - 400 * 86_400_000),
    })
    .returning();
  userIds.push(u!.id);
  if (login) {
    await db().insert(accounts).values({ userId: u!.id, type: "oauth", provider: "github", providerAccountId: `it-${name}-${run}`, login });
  }
  return (await loadActor(db(), u!.id))!;
}

const runGames = () =>
  or(
    inArray(games.wikidataId, [QID_A, QID_B, QID_LINKED]),
    inArray(games.igdbId, [IGDB_LINKED, IGDB_ONLY]),
    like(games.title, `%${run}%`),
  );

beforeAll(async () => {
  await redis().del("igdb:token");
  submitter = await makeUser("itcatsub", "tier_2_developer", "user", `catsub-${run}`);
  admin = await makeUser("itcatadmin", "tier_2_developer", "admin");
  mod = await makeUser("itcatmod", "tier_2_developer", "moderator");
});

afterAll(async () => {
  const ids = (await db().select({ id: games.id }).from(games).where(runGames())).map((g) => g.id);
  if (ids.length) await db().delete(projects).where(inArray(projects.gameId, ids));
  if (ids.length) await db().delete(games).where(inArray(games.id, ids));
  if (userIds.length) {
    await db().delete(moderationActions).where(inArray(moderationActions.actorId, userIds));
    await db().delete(users).where(inArray(users.id, userIds));
  }
  await redis().del("igdb:token");
  vi.unstubAllGlobals();
  await sql().end();
  redis().disconnect();
});

const inTx = <T>(fn: (tx: Parameters<Parameters<ReturnType<typeof db>["transaction"]>[0]>[0]) => Promise<T>) =>
  db().transaction(fn);

describe("resolveGame", () => {
  it("creates a Wikidata game once and reuses it by QID", async () => {
    const first = await inTx((tx) => resolveGame(tx, { kind: "wikidata", qid: QID_A, platform: "Dreamcast" }));
    const [row] = await db().select().from(games).where(eq(games.id, first));
    expect(row).toMatchObject({ title: `Catalog Fighter ${run}`, originalPlatform: "Dreamcast", releaseYear: 1999, wikidataId: QID_A });

    fetchCount = 0;
    const again = await inTx((tx) => resolveGame(tx, { kind: "wikidata", qid: QID_A }));
    expect(again).toBe(first);
    expect(fetchCount).toBe(0);
  });

  it("defaults to the platform named in the description, ignoring unknown requested platforms", async () => {
    const id = await inTx((tx) => resolveGame(tx, { kind: "wikidata", qid: QID_B, platform: "Game Boy" }));
    const [row] = await db().select().from(games).where(eq(games.id, id));
    expect(row!.originalPlatform).toBe("Arcade");
  });

  it("links an IGDB pick to its Wikidata item via P5794", async () => {
    const id = await inTx((tx) => resolveGame(tx, { kind: "igdb", id: IGDB_LINKED }));
    const [row] = await db().select().from(games).where(eq(games.id, id));
    expect(row).toMatchObject({ wikidataId: QID_LINKED, igdbId: IGDB_LINKED });

    const viaWikidata = await inTx((tx) => resolveGame(tx, { kind: "wikidata", qid: QID_LINKED }));
    expect(viaWikidata).toBe(id);
  });

  it("stores IGDB-only games without a QID", async () => {
    const id = await inTx((tx) => resolveGame(tx, { kind: "igdb", id: IGDB_ONLY }));
    const [row] = await db().select().from(games).where(eq(games.id, id));
    expect(row).toMatchObject({ wikidataId: null, igdbId: IGDB_ONLY, originalPlatform: "PS2" });
  });

  it("rejects items that aren't video games", async () => {
    await expect(inTx((tx) => resolveGame(tx, { kind: "wikidata", qid: "Q9999999999999" }))).rejects.toMatchObject({ status: 404 });
  });
});

describe("submitting with a catalog game", () => {
  const owner = () => `catsub-${run}`;
  let projectId: string;
  let slug: string;

  it("creates the game row and stores the game version", async () => {
    slug = `it-cat-${run}`;
    const project = await createProject(
      db(),
      submitter,
      {
        slug,
        name: "Catalog Submission",
        summary: "Submitted through the form path.",
        type: "decomp",
        repoUrl: `https://github.com/${owner()}/sf3.git`,
        gameVersion: "Rev A (990608)",
        isOpenSource: true,
        isAssetFree: true,
        aiAssistedTag: false,
      },
      { ...hooks, resolveGameId: (tx) => resolveGame(tx, { kind: "wikidata", qid: QID_A }) },
    );
    projectId = project.id;
    expect(project.repoUrl).toBe(`https://github.com/${owner()}/sf3`);
    expect(project.gameVersion).toBe("Rev A (990608)");
    expect(project.maintainerUserId).toBe(submitter.id);
    const [game] = await db().select().from(games).where(eq(games.id, project.gameId));
    expect(game!.wikidataId).toBe(QID_A);
  });

  it.each(["sf3", "SF3.git", "sf3/tree/main"])("rejects the same repo again (%s)", async (suffix) => {
    const err = await createProject(
      db(),
      submitter,
      {
        slug: `it-dup-${run}`,
        name: "Duplicate",
        summary: "Same repository, different spelling.",
        type: "decomp",
        repoUrl: `https://github.com/${owner().toUpperCase()}/${suffix}`,
        isOpenSource: true,
        isAssetFree: true,
        aiAssistedTag: false,
      },
      { ...hooks, resolveGameId: (tx) => resolveGame(tx, { kind: "wikidata", qid: QID_A }) },
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MutationError);
    expect(err).toMatchObject({ status: 409, message: expect.stringContaining(`/p/${slug}`) });
  });

  it("lets the maintainer publish a release picked from the form", async () => {
    const hash = "c".repeat(64);
    const release = await publishProjectRelease(db(), submitter, { projectId, versionTag: "v1.0.0", sha256Hash: hash }, hooks);
    expect(release).toMatchObject({ versionTag: "v1.0.0", sha256Hash: hash });
    await expect(
      publishProjectRelease(db(), submitter, { projectId, versionTag: "v1.0.0" }, hooks),
    ).rejects.toMatchObject({ status: 409 });
    await expect(publishProjectRelease(db(), admin, { projectId, versionTag: "v2" }, hooks)).rejects.toMatchObject({ status: 403 });
  });
});

describe("admin game management", () => {
  const auditFor = (action: string, targetId: string) =>
    db()
      .select()
      .from(moderationActions)
      .where(and(eq(moderationActions.action, action), eq(moderationActions.targetId, targetId)));

  it("creates, edits and merges games with audit rows", async () => {
    const homebrew = await createGame(db(), mod, {
      title: `Homebrew ${run}`,
      originalPlatform: "GBA",
      releaseYear: null,
      wikidataId: null,
      igdbId: null,
      note: "not in any catalog",
    });
    expect(await auditFor("game.create", homebrew.id)).toHaveLength(1);

    await expect(
      createGame(db(), mod, { title: "Bogus", originalPlatform: "PC", releaseYear: null, wikidataId: "Q9999999999999", igdbId: null }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      createGame(db(), mod, { title: "Dup", originalPlatform: "PC", releaseYear: null, wikidataId: QID_A, igdbId: null }),
    ).rejects.toMatchObject({ status: 409 });

    const edited = await updateGame(db(), mod, {
      gameId: homebrew.id,
      title: `Homebrew ${run}`,
      originalPlatform: "GBA",
      releaseYear: 2004,
      wikidataId: null,
      igdbId: null,
    });
    expect(edited.releaseYear).toBe(2004);
    const [upd] = await auditFor("game.update", homebrew.id);
    expect(upd!.metadata).toMatchObject({ changes: { releaseYear: { from: null, to: 2004 } } });

    const [target] = await db().select().from(games).where(eq(games.wikidataId, QID_A));
    const [moving] = await db()
      .insert(projects)
      .values({ gameId: homebrew.id, slug: `it-move-${run}`, name: "Mover", summary: "Moves on merge.", type: "mod", isAssetFree: true })
      .returning();

    await expect(mergeGames(db(), mod, { sourceId: homebrew.id, targetId: target!.id })).rejects.toMatchObject({ status: 403 });
    const result = await mergeGames(db(), admin, { sourceId: homebrew.id, targetId: target!.id, note: "dupe" });
    expect(result.moved).toBe(1);
    const [movedRow] = await db().select().from(projects).where(eq(projects.id, moving!.id));
    expect(movedRow!.gameId).toBe(target!.id);
    expect(await db().select().from(games).where(eq(games.id, homebrew.id))).toHaveLength(0);
    const [merge] = await auditFor("game.merge", target!.id);
    expect(merge!.metadata).toMatchObject({ mergedTitle: `Homebrew ${run}`, movedProjects: 1 });

    const { rows } = await listAdminGames({ q: `Catalog Fighter ${run}`, linked: "all", page: 1 });
    expect(rows).toEqual([expect.objectContaining({ id: target!.id, projectCount: 2 })]);
  });

  it("refuses to merge games pointing at different Wikidata items", async () => {
    const [a] = await db().select().from(games).where(eq(games.wikidataId, QID_A));
    const [b] = await db().select().from(games).where(eq(games.wikidataId, QID_B));
    await expect(mergeGames(db(), admin, { sourceId: a!.id, targetId: b!.id })).rejects.toMatchObject({ status: 409 });
  });
});
