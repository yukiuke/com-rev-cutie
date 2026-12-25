import { desc, eq, inArray, or, sql } from "drizzle-orm";
import { games } from "@db/schema";
import type { Database, DbOrTx } from "@/lib/db";
import { MutationError } from "@/lib/services/mutations";
import type { GameChoice } from "@/lib/validation/schemas";
import { getIgdbGame, igdbEnabled, searchIgdbGames } from "./igdb";
import {
  type CatalogStatus,
  type ExternalGame,
  type GameCandidate,
  type GameSearchResult,
  slugifyTitle,
} from "./types";
import { findWikidataByIgdbSlug, getWikidataGame, searchWikidataGames } from "./wikidata";

const LOCAL_LIMIT = 6;
const FUZZY = 0.4;

type GameRow = typeof games.$inferSelect;

const fromRow = (g: GameRow): GameCandidate => ({
  source: "local",
  localId: g.id,
  wikidataId: g.wikidataId,
  igdbId: g.igdbId,
  title: g.title,
  description: null,
  platforms: [g.originalPlatform],
  releaseYear: g.releaseYear,
});

const fromExternal = (g: ExternalGame): GameCandidate => ({
  source: g.source,
  localId: null,
  wikidataId: g.wikidataId,
  igdbId: g.igdbId,
  title: g.title,
  description: g.description,
  platforms: g.platforms,
  releaseYear: g.releaseYear,
});

export async function searchLocalGames(db: Database, q: string, limit = LOCAL_LIMIT): Promise<GameRow[]> {
  const term = q.trim().slice(0, 100);
  if (term.length < 2) return [];
  return db
    .select()
    .from(games)
    .where(sql`(${games.title} ILIKE ${`%${term.replace(/[\\%_]/g, "\\$&")}%`} OR word_similarity(${term}, ${games.title}) >= ${FUZZY})`)
    .orderBy(desc(sql`word_similarity(${term}, ${games.title})`), games.title)
    .limit(limit);
}

async function externalSearch(q: string): Promise<{ games: ExternalGame[]; status: GameSearchResult["status"] }> {
  let wikidata: CatalogStatus = "ok";
  let found: ExternalGame[] = [];
  try {
    found = await searchWikidataGames(q);
    if (found.length === 0) wikidata = "empty";
  } catch (err) {
    console.warn("[games] wikidata search failed", err);
    wikidata = "error";
  }
  if (found.length > 0) return { games: found, status: { wikidata, igdb: "skipped" } };

  if (!igdbEnabled()) return { games: [], status: { wikidata, igdb: "disabled" } };
  try {
    found = await searchIgdbGames(q);
    return { games: found, status: { wikidata, igdb: found.length ? "ok" : "empty" } };
  } catch (err) {
    console.warn("[games] igdb search failed", err);
    return { games: [], status: { wikidata, igdb: "error" } };
  }
}

/**
 * Local games first, then Wikidata, then IGDB when Wikidata has nothing or is
 * down. External hits we already store collapse into their local row.
 */
export async function searchGames(db: Database, q: string): Promise<GameSearchResult> {
  const [local, external] = await Promise.all([searchLocalGames(db, q), externalSearch(q)]);

  const qids = external.games.map((g) => g.wikidataId).filter((v): v is string => !!v);
  const igdbIds = external.games.map((g) => g.igdbId).filter((v): v is number => v !== null);
  const known =
    qids.length || igdbIds.length
      ? await db
          .select()
          .from(games)
          .where(
            or(
              qids.length ? inArray(games.wikidataId, qids) : undefined,
              igdbIds.length ? inArray(games.igdbId, igdbIds) : undefined,
            ),
          )
      : [];

  const results: GameCandidate[] = local.map(fromRow);
  const seen = new Set(local.map((g) => g.id));
  for (const g of external.games) {
    const row = known.find((k) => (g.wikidataId && k.wikidataId === g.wikidataId) || (g.igdbId && k.igdbId === g.igdbId));
    if (row) {
      if (!seen.has(row.id)) results.push(fromRow(row));
      seen.add(row.id);
    } else {
      results.push(fromExternal(g));
    }
  }
  return { results: results.slice(0, 14), status: external.status };
}

async function uniqueSlug(tx: DbOrTx, title: string, suffixes: string[]): Promise<string> {
  const base = slugifyTitle(title);
  for (const candidate of [base, ...suffixes.map((s) => `${base}-${s}`.slice(0, 120))]) {
    const [hit] = await tx.select({ id: games.id }).from(games).where(eq(games.slug, candidate)).limit(1);
    if (!hit) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`.slice(0, 120);
}

function pickPlatform(game: ExternalGame, requested: string | undefined): string {
  if (requested && game.platforms.includes(requested)) return requested;
  return game.platforms[0] ?? "Unknown";
}

async function insertExternal(tx: DbOrTx, game: ExternalGame, platform: string | undefined): Promise<string> {
  const slug = await uniqueSlug(tx, game.title, [
    ...(game.releaseYear ? [String(game.releaseYear)] : []),
    ...(game.wikidataId ? [game.wikidataId.toLowerCase()] : []),
    ...(game.igdbId ? [`igdb-${game.igdbId}`] : []),
  ]);
  const [row] = await tx
    .insert(games)
    .values({
      slug,
      title: game.title,
      originalPlatform: pickPlatform(game, platform),
      releaseYear: game.releaseYear,
      wikidataId: game.wikidataId,
      igdbId: game.igdbId,
    })
    .onConflictDoNothing()
    .returning({ id: games.id });
  if (row) return row.id;
  // Lost a race on the external-ID unique constraint: use the winner's row.
  const [existing] = await tx
    .select({ id: games.id })
    .from(games)
    .where(
      or(
        game.wikidataId ? eq(games.wikidataId, game.wikidataId) : undefined,
        game.igdbId ? eq(games.igdbId, game.igdbId) : undefined,
      ),
    )
    .limit(1);
  if (!existing) throw new MutationError(409, "Couldn't save that game. Try again.");
  return existing.id;
}

/**
 * Fetches (and caches) the external record behind a choice before the project
 * transaction opens, so `resolveGame` doesn't hold a transaction across a slow
 * catalog call. Errors are swallowed here and resurface inside `resolveGame`.
 */
export async function warmGameChoice(choice: GameChoice): Promise<void> {
  try {
    if (choice.kind === "wikidata") await getWikidataGame(choice.qid);
    if (choice.kind === "igdb" && igdbEnabled()) {
      const game = await getIgdbGame(choice.id);
      if (game?.igdbSlug) await findWikidataByIgdbSlug(game.igdbSlug);
    }
  } catch {
    /* resolveGame reports it */
  }
}

/**
 * Turns the form's game choice into a `games.id`. External picks are
 * re-fetched server-side (the client's copy is never trusted) and upserted on
 * their catalog ID, so two submitters of the same game share one row.
 */
export async function resolveGame(tx: DbOrTx, choice: GameChoice): Promise<string> {
  if (choice.kind === "local") {
    const [row] = await tx.select({ id: games.id }).from(games).where(eq(games.id, choice.id)).limit(1);
    if (!row) throw new MutationError(404, "Game not found.");
    return row.id;
  }

  if (choice.kind === "wikidata") {
    const [known] = await tx.select({ id: games.id }).from(games).where(eq(games.wikidataId, choice.qid)).limit(1);
    if (known) return known.id;
    const game = await getWikidataGame(choice.qid).catch(() => {
      throw new MutationError(400, "Wikidata is unavailable right now. Try again in a minute.");
    });
    if (!game) throw new MutationError(404, "That Wikidata item isn't a video game.");
    return insertExternal(tx, game, choice.platform);
  }

  const [known] = await tx.select({ id: games.id }).from(games).where(eq(games.igdbId, choice.id)).limit(1);
  if (known) return known.id;
  if (!igdbEnabled()) throw new MutationError(400, "IGDB lookups aren't configured on this site.");
  const game = await getIgdbGame(choice.id).catch(() => {
    throw new MutationError(400, "IGDB is unavailable right now. Try again in a minute.");
  });
  if (!game) throw new MutationError(404, "Game not found on IGDB.");

  // Prefer the Wikidata identity when Wikidata links this IGDB entry (P5794).
  const qid = game.igdbSlug ? await findWikidataByIgdbSlug(game.igdbSlug).catch(() => null) : null;
  if (qid) {
    const [byQid] = await tx.select({ id: games.id, igdbId: games.igdbId }).from(games).where(eq(games.wikidataId, qid)).limit(1);
    if (byQid) {
      if (byQid.igdbId === null) await tx.update(games).set({ igdbId: game.igdbId }).where(eq(games.id, byQid.id));
      return byQid.id;
    }
  }
  return insertExternal(tx, { ...game, wikidataId: qid }, choice.platform);
}
