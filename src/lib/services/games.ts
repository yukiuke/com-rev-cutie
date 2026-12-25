import { eq, sql } from "drizzle-orm";
import { games, projects } from "@db/schema";
import type { Database, DbOrTx } from "@/lib/db";
import { getIgdbGame, igdbEnabled } from "@/lib/games/igdb";
import { slugifyTitle } from "@/lib/games/types";
import { getWikidataGame } from "@/lib/games/wikidata";
import type { z } from "zod";
import type { createGameSchema, mergeGamesSchema, updateGameSchema } from "@/lib/validation/schemas";
import { audit, requirePermission } from "./moderation";
import { type Actor, MutationError } from "./mutations";

type CreateGameInput = z.output<typeof createGameSchema>;
type UpdateGameInput = z.output<typeof updateGameSchema>;
type MergeGamesInput = z.output<typeof mergeGamesSchema>;

function pgCode(err: unknown): string | undefined {
  const e = err as { code?: unknown; cause?: { code?: unknown } };
  return typeof e?.code === "string" ? e.code : typeof e?.cause?.code === "string" ? e.cause.code : undefined;
}

const ID_TAKEN = "Another game already has that Wikidata or IGDB ID. Merge the two instead.";

/** Confirms a staff-entered catalog ID points at a real video game before storing it. */
async function verifyCatalogIds(input: { wikidataId: string | null; igdbId: number | null }) {
  if (input.wikidataId) {
    const game = await getWikidataGame(input.wikidataId).catch(() => {
      throw new MutationError(400, "Couldn't reach Wikidata to check that ID. Try again shortly.");
    });
    if (!game) throw new MutationError(400, `${input.wikidataId} isn't a video game on Wikidata.`);
  }
  if (input.igdbId !== null) {
    if (!igdbEnabled()) throw new MutationError(400, "IGDB isn't configured, so IGDB IDs can't be checked.");
    const game = await getIgdbGame(input.igdbId).catch(() => {
      throw new MutationError(400, "Couldn't reach IGDB to check that ID. Try again shortly.");
    });
    if (!game) throw new MutationError(400, `IGDB has no game with ID ${input.igdbId}.`);
  }
}

async function freeSlug(tx: DbOrTx, title: string, year: number | null, exceptId?: string): Promise<string> {
  const base = slugifyTitle(title);
  const candidates = [base, ...(year ? [`${base}-${year}`] : [])];
  for (const c of candidates) {
    const [hit] = await tx.select({ id: games.id }).from(games).where(eq(games.slug, c)).limit(1);
    if (!hit || hit.id === exceptId) return c;
  }
  return `${base}-${Date.now().toString(36)}`.slice(0, 120);
}

export async function createGame(db: Database, actor: Actor, input: CreateGameInput) {
  requirePermission(actor, "game.edit");
  await verifyCatalogIds(input);
  return db
    .transaction(async (tx) => {
      const [row] = await tx
        .insert(games)
        .values({
          slug: await freeSlug(tx, input.title, input.releaseYear),
          title: input.title,
          originalPlatform: input.originalPlatform,
          releaseYear: input.releaseYear,
          wikidataId: input.wikidataId,
          igdbId: input.igdbId,
        })
        .returning();
      await audit(tx, actor, {
        action: "game.create",
        targetType: "game",
        targetId: row!.id,
        note: input.note,
        metadata: { title: row!.title, wikidataId: row!.wikidataId, igdbId: row!.igdbId },
      });
      return row!;
    })
    .catch((err: unknown) => {
      if (pgCode(err) === "23505") throw new MutationError(409, ID_TAKEN);
      throw err;
    });
}

const EDITABLE = ["title", "originalPlatform", "releaseYear", "wikidataId", "igdbId"] as const;

export async function updateGame(db: Database, actor: Actor, input: UpdateGameInput) {
  requirePermission(actor, "game.edit");
  const [before] = await db.select().from(games).where(eq(games.id, input.gameId)).limit(1);
  if (!before) throw new MutationError(404, "Game not found.");

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of EDITABLE) if (before[k] !== input[k]) changes[k] = { from: before[k], to: input[k] };
  if (Object.keys(changes).length === 0) return before;
  await verifyCatalogIds({
    wikidataId: changes.wikidataId ? input.wikidataId : null,
    igdbId: changes.igdbId ? input.igdbId : null,
  });

  const updated = await db
    .transaction(async (tx) => {
      const [row] = await tx
        .update(games)
        .set({
          title: input.title,
          originalPlatform: input.originalPlatform,
          releaseYear: input.releaseYear,
          wikidataId: input.wikidataId,
          igdbId: input.igdbId,
        })
        .where(eq(games.id, input.gameId))
        .returning();
      await audit(tx, actor, {
        action: "game.update",
        targetType: "game",
        targetId: input.gameId,
        note: input.note,
        metadata: { title: row!.title, changes },
      });
      return row!;
    })
    .catch((err: unknown) => {
      if (pgCode(err) === "23505") throw new MutationError(409, ID_TAKEN);
      throw err;
    });
  return updated;
}

/**
 * Moves every project from `source` onto `target`, copies over catalog IDs the
 * target lacks, then deletes `source`. Admin only.
 */
export async function mergeGames(db: Database, actor: Actor, input: MergeGamesInput) {
  requirePermission(actor, "game.merge");
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(games)
      .where(sql`${games.id} IN (${input.sourceId}, ${input.targetId})`)
      .for("update");
    const source = rows.find((r) => r.id === input.sourceId);
    const target = rows.find((r) => r.id === input.targetId);
    if (!source || !target) throw new MutationError(404, "Game not found.");
    if (source.wikidataId && target.wikidataId && source.wikidataId !== target.wikidataId) {
      throw new MutationError(409, "These games point at different Wikidata items; they're probably not duplicates.");
    }

    const moved = await tx
      .update(projects)
      .set({ gameId: target.id })
      .where(eq(projects.gameId, source.id))
      .returning({ id: projects.id });

    const carry = {
      wikidataId: target.wikidataId ?? source.wikidataId,
      igdbId: target.igdbId ?? source.igdbId,
      releaseYear: target.releaseYear ?? source.releaseYear,
    };
    await tx.delete(games).where(eq(games.id, source.id));
    await tx.update(games).set(carry).where(eq(games.id, target.id));

    await audit(tx, actor, {
      action: "game.merge",
      targetType: "game",
      targetId: target.id,
      note: input.note,
      metadata: {
        title: target.title,
        mergedTitle: source.title,
        mergedSlug: source.slug,
        mergedId: source.id,
        movedProjects: moved.length,
      },
    });
    return { moved: moved.length, target };
  });
}
