import { z } from "zod";
import { cachedJson, readStrings, writeStrings } from "@/lib/cache";
import { getJson } from "@/lib/forge/client";
import { CatalogUnavailableError, cleanQuery, type ExternalGame, rankPlatforms } from "./types";

const API = "https://www.wikidata.org/w/api.php";
const VIDEO_GAME = "Q7889";
const QID = /^Q[1-9][0-9]{0,12}$/;
const TIMEOUT_MS = 6_000;

export const isQid = (v: string) => QID.test(v);

const apiError = z.object({ error: z.object({ code: z.string(), info: z.string().optional() }) });

/** MediaWiki reports failures (e.g. `cirrussearch-too-busy-error`) as HTTP 200 with an `error` body. */
async function callApi<T>(params: Record<string, string>, schema: z.ZodType<T>): Promise<T> {
  const qs = new URLSearchParams({ ...params, format: "json", formatversion: "2", maxlag: "5" });
  const body = await getJson(`${API}?${qs}`, z.unknown(), {}, { timeoutMs: TIMEOUT_MS });
  const err = apiError.safeParse(body);
  if (err.success) throw new CatalogUnavailableError(`wikidata: ${err.data.error.code}`);
  return schema.parse(body);
}

const searchShape = z.object({
  query: z.object({ search: z.array(z.object({ title: z.string() })) }),
});

const entityId = z.object({ id: z.string() });
const snak = <T extends z.ZodTypeAny>(value: T) =>
  z.object({
    rank: z.string().optional(),
    mainsnak: z.object({ datavalue: z.object({ value }).optional() }),
  });
const label = z.object({ value: z.string() });

const entityShape = z.object({
  id: z.string(),
  missing: z.unknown().optional(),
  labels: z.record(z.string(), label).optional(),
  descriptions: z.record(z.string(), label).optional(),
  claims: z
    .object({
      P31: z.array(snak(entityId)).optional(),
      P400: z.array(snak(entityId)).optional(),
      P577: z.array(snak(z.object({ time: z.string() }))).optional(),
      P5794: z.array(snak(z.string())).optional(),
    })
    .loose()
    .optional(),
});
const entitiesShape = z.object({ entities: z.record(z.string(), entityShape) });

const values = <T>(claims: Array<{ rank?: string; mainsnak: { datavalue?: { value: T } } }> | undefined): T[] =>
  (claims ?? [])
    .filter((c) => c.rank !== "deprecated")
    .map((c) => c.mainsnak.datavalue?.value)
    .filter((v): v is T => v !== undefined);

async function platformLabels(ids: string[]): Promise<Record<string, string>> {
  const wanted = [...new Set(ids)].filter(isQid).slice(0, 50);
  if (wanted.length === 0) return {};
  const out: Record<string, string> = {};
  const cached = await readStrings(wanted.map((id) => `wd:platform:${id}`));
  const missing = wanted.filter((id, i) => {
    const hit = cached[i];
    if (hit) out[id] = hit;
    return !hit;
  });
  if (missing.length > 0) {
    const body = await callApi(
      { action: "wbgetentities", ids: missing.join("|"), props: "labels", languages: "en", languagefallback: "1" },
      entitiesShape,
    );
    const fresh: Array<[string, string]> = [];
    for (const id of missing) {
      const value = body.entities[id]?.labels?.en?.value?.slice(0, 120);
      if (value) {
        out[id] = value;
        fresh.push([`wd:platform:${id}`, value]);
      }
    }
    await writeStrings(fresh, 30 * 86_400);
  }
  return out;
}

async function fetchEntities(ids: string[]): Promise<ExternalGame[]> {
  const wanted = ids.filter(isQid).slice(0, 20);
  if (wanted.length === 0) return [];
  const body = await callApi(
    {
      action: "wbgetentities",
      ids: wanted.join("|"),
      props: "labels|descriptions|claims",
      languages: "en",
      languagefallback: "1",
    },
    entitiesShape,
  );
  const entities = wanted.map((id) => body.entities[id]).filter((e) => e && e.missing === undefined);
  const games = entities.filter((e) => values(e!.claims?.P31).some((v) => v.id === VIDEO_GAME));
  const labels = await platformLabels(games.flatMap((e) => values(e!.claims?.P400).map((v) => v.id)));

  return games.map((e) => {
    const description = e!.descriptions?.en?.value?.slice(0, 200) ?? null;
    const years = values(e!.claims?.P577)
      .map((t) => Number(t.time.match(/^[+]?(\d{4})-/)?.[1]))
      .filter((y) => y >= 1950 && y <= 2100);
    const platforms = values(e!.claims?.P400)
      .map((v) => labels[v.id])
      .filter((l): l is string => !!l);
    return {
      source: "wikidata" as const,
      wikidataId: e!.id,
      igdbId: null,
      igdbSlug: values(e!.claims?.P5794)[0]?.slice(0, 120) ?? null,
      title: (e!.labels?.en?.value ?? e!.id).slice(0, 200),
      description,
      platforms: rankPlatforms(platforms, description),
      releaseYear: years.length ? Math.min(...years) : null,
    };
  });
}

/** Full-text search restricted to items that are an instance of "video game". Cached for a day. */
export async function searchWikidataGames(q: string, limit = 8): Promise<ExternalGame[]> {
  const query = cleanQuery(q);
  if (query.length < 2) return [];
  return cachedJson(`wd:search:${limit}:${query.toLowerCase()}`, 86_400, async () => {
    const body = await callApi(
      {
        action: "query",
        list: "search",
        srsearch: `haswbstatement:P31=${VIDEO_GAME} ${query}`,
        srnamespace: "0",
        srlimit: String(limit),
      },
      searchShape,
    );
    return fetchEntities(body.query.search.map((s) => s.title));
  });
}

/** One game by QID, or null if it doesn't exist or isn't a video game. Cached for a week. */
export async function getWikidataGame(qid: string): Promise<ExternalGame | null> {
  if (!isQid(qid)) return null;
  return cachedJson(`wd:entity:${qid}`, 7 * 86_400, async () => (await fetchEntities([qid]))[0] ?? null);
}

/** Wikidata item that lists `igdbSlug` as its IGDB game ID (P5794), if any. */
export async function findWikidataByIgdbSlug(igdbSlug: string): Promise<string | null> {
  if (!/^[a-z0-9-]{1,120}$/.test(igdbSlug)) return null;
  return cachedJson(`wd:igdb:${igdbSlug}`, 86_400, async () => {
    const body = await callApi(
      { action: "query", list: "search", srsearch: `haswbstatement:P5794=${igdbSlug}`, srnamespace: "0", srlimit: "1" },
      searchShape,
    );
    const qid = body.query.search[0]?.title;
    return qid && isQid(qid) ? qid : null;
  });
}
