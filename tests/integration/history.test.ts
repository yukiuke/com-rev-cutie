import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { games, projectReleases, projects, projectScoreHistory } from "@db/schema";
import { db, sql } from "@/lib/db";
import { CARD_HISTORY_DAYS, DETAIL_HISTORY_DAYS, getScoreHistory, searchProjects } from "@/lib/queries";
import { dailyWindow, todayUtc } from "@/lib/scoring/history";
import { recalculateProject } from "@/worker/jobs/recalculateScores";

const run = randomBytes(3).toString("hex");
let gameId: string;
let projectId: string;
const name = `History Probe ${run}`;

const search = async () => {
  const results = await searchProjects({ q: name, type: [], os: [], hideLowOriginality: false, limit: 24 });
  return results.find((r) => r.id === projectId)!;
};

beforeAll(async () => {
  const [g] = await db()
    .insert(games)
    .values({ slug: `hist-game-${run}`, title: `History Fighter ${run}`, originalPlatform: "Arcade" })
    .returning();
  gameId = g!.id;
  const [p] = await db()
    .insert(projects)
    .values({
      gameId,
      slug: `hist-proj-${run}`,
      name,
      summary: "Score history integration test project.",
      type: "mod",
      isOpenSource: true,
      hasCiBuilds: true,
    })
    .returning();
  projectId = p!.id;
  await db().insert(projectReleases).values({ projectId, versionTag: "v1", isLatest: true, vtMaliciousCount: 0 });
});

afterAll(async () => {
  await db().delete(games).where(eq(games.id, gameId));
  await sql().end();
});

describe("score history snapshots", () => {
  it("keeps one row per project per UTC day with the latest values", async () => {
    await recalculateProject(db(), projectId);
    await db().update(projects).set({ isOpenSource: false, hasCiBuilds: false }).where(eq(projects.id, projectId));
    const latest = (await recalculateProject(db(), projectId))!;

    const rows = await db().select().from(projectScoreHistory).where(eq(projectScoreHistory.projectId, projectId));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.day).toBe(todayUtc());
    expect(rows[0]!.compositeSignalScore).toBe(latest.compositeSignalScore);
    expect(rows[0]!.securityTrustIndex).toBe(latest.securityTrustIndex);
    expect(rows[0]!.totalReviews).toBe(latest.totalReviews);
  });

  it("returns fixed-length series with leading nulls and today's value last", async () => {
    const history = await getScoreHistory(projectId);
    expect(history.days).toHaveLength(DETAIL_HISTORY_DAYS);
    expect(history.days.at(-1)).toBe(todayUtc());
    expect(history.signal).toHaveLength(DETAIL_HISTORY_DAYS);
    expect(history.sti).toHaveLength(DETAIL_HISTORY_DAYS);
    expect(history.signal[0]).toBeNull();
    expect(typeof history.signal.at(-1)).toBe("number");
    expect(typeof history.sti.at(-1)).toBe("number");

    const card = await search();
    expect(card.history).toHaveLength(CARD_HISTORY_DAYS);
    expect(card.history[0]).toBeNull();
    expect(card.history.at(-1)).toBe(history.signal.at(-1));
  });

  it("seeds the window from the last snapshot before it", async () => {
    const old = dailyWindow(45, todayUtc())[0]!;
    await db()
      .insert(projectScoreHistory)
      .values({ projectId, day: old, compositeSignalScore: 12.5, securityTrustIndex: 40, totalReviews: 0 });

    const card = await search();
    expect(card.history[0]).toBe(12.5);
    expect(card.history.every((v) => v !== null)).toBe(true);

    const history = await getScoreHistory(projectId, 30);
    expect(history.sti[0]).toBe(40);

    await db()
      .delete(projectScoreHistory)
      .where(and(eq(projectScoreHistory.projectId, projectId), eq(projectScoreHistory.day, old)));
  });
});
