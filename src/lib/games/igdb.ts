import { z } from "zod";
import { cachedJson } from "@/lib/cache";
import { env } from "@/lib/env";
import { getJson, UpstreamError } from "@/lib/forge/client";
import { redis } from "@/lib/redis";
import { CatalogUnavailableError, cleanQuery, type ExternalGame, rankPlatforms } from "./types";

const TOKEN_URL = "https://id.twitch.tv/oauth2/token";
const GAMES_URL = "https://api.igdb.com/v4/games";
const TOKEN_KEY = "igdb:token";
const TIMEOUT_MS = 6_000;
const FIELDS = "fields name,slug,summary,first_release_date,platforms.name,platforms.abbreviation;";

export function igdbEnabled(): boolean {
  const e = env();
  return !!(e.IGDB_CLIENT_ID && e.IGDB_CLIENT_SECRET);
}

const tokenShape = z.object({ access_token: z.string().min(10).max(200), expires_in: z.number().positive() });

/** Twitch client-credentials token, shared across processes via Redis until shortly before expiry. */
async function accessToken(): Promise<string> {
  const e = env();
  if (!e.IGDB_CLIENT_ID || !e.IGDB_CLIENT_SECRET) throw new CatalogUnavailableError("igdb: not configured");
  const cached = await redis()
    .get(TOKEN_KEY)
    .catch(() => null);
  if (cached) return cached;

  const qs = new URLSearchParams({
    client_id: e.IGDB_CLIENT_ID,
    client_secret: e.IGDB_CLIENT_SECRET,
    grant_type: "client_credentials",
  });
  const body = await getJson(`${TOKEN_URL}?${qs}`, tokenShape, {}, { method: "POST", timeoutMs: TIMEOUT_MS });
  if (!body) throw new CatalogUnavailableError("igdb: token endpoint returned 404");
  const ttl = Math.max(60, Math.floor(body.expires_in) - 300);
  await redis()
    .set(TOKEN_KEY, body.access_token, "EX", ttl)
    .catch(() => {});
  return body.access_token;
}

const gameShape = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  slug: z.string().optional(),
  summary: z.string().optional(),
  first_release_date: z.number().optional(),
  platforms: z
    .array(z.object({ name: z.string().optional(), abbreviation: z.string().optional() }))
    .optional()
    .default([]),
});
const gamesShape = z.array(gameShape);

async function query(body: string): Promise<z.infer<typeof gamesShape>> {
  const token = await accessToken();
  const res = await getJson(
    GAMES_URL,
    gamesShape,
    { "Client-ID": env().IGDB_CLIENT_ID!, Authorization: `Bearer ${token}`, "Content-Type": "text/plain" },
    { method: "POST", body, timeoutMs: TIMEOUT_MS },
  ).catch(async (err: unknown) => {
    // A revoked/expired token surfaces as 401; drop it so the next call re-authenticates.
    if (err instanceof UpstreamError && err.status === 401) await redis().del(TOKEN_KEY).catch(() => {});
    throw err;
  });
  return res ?? [];
}

function toExternal(g: z.infer<typeof gameShape>): ExternalGame {
  const description = g.summary ? g.summary.slice(0, 200) : null;
  const year = g.first_release_date ? new Date(g.first_release_date * 1000).getUTCFullYear() : null;
  return {
    source: "igdb",
    wikidataId: null,
    igdbId: g.id,
    igdbSlug: g.slug && /^[a-z0-9-]{1,120}$/.test(g.slug) ? g.slug : null,
    title: g.name.slice(0, 200),
    description,
    platforms: rankPlatforms(
      g.platforms.map((p) => p.name ?? p.abbreviation ?? "").filter(Boolean),
      description,
    ),
    releaseYear: year && year >= 1950 && year <= 2100 ? year : null,
  };
}

/** Apicalypse string literal: quotes, backslashes and semicolons are stripped by `cleanQuery`. */
export async function searchIgdbGames(q: string, limit = 8): Promise<ExternalGame[]> {
  const term = cleanQuery(q);
  if (term.length < 2) return [];
  return cachedJson(`igdb:search:${limit}:${term.toLowerCase()}`, 86_400, async () =>
    (await query(`search "${term}"; ${FIELDS} limit ${limit};`)).map(toExternal),
  );
}

export async function getIgdbGame(id: number): Promise<ExternalGame | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return cachedJson(`igdb:game:${id}`, 7 * 86_400, async () => {
    const [g] = await query(`${FIELDS} where id = ${id}; limit 1;`);
    return g ? toExternal(g) : null;
  });
}
