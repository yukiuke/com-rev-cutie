import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { games, projects, projectScoreSummaries } from "@db/schema";
import { db, sql } from "@/lib/db";
import { searchProjects } from "@/lib/queries";

const run = randomBytes(3).toString("hex");
const prefix = `SearchProbe ${run}`;

let gameId: string;
let rootId: string;
let lowForkId: string;
let highForkId: string;

beforeAll(async () => {
  const [g] = await db()
    .insert(games)
    .values({ slug: `search-game-${run}`, title: `Search Fighter ${run}`, originalPlatform: "Arcade" })
    .returning();
  gameId = g!.id;

  const [root] = await db()
    .insert(projects)
    .values({
      gameId,
      slug: `search-root-${run}`,
      name: `${prefix} Root`,
      summary: "Root project whose originality is below 2.5.",
      type: "decomp",
      isOpenSource: true,
      hasCiBuilds: true,
    })
    .returning();
  rootId = root!.id;

  const [lowFork] = await db()
    .insert(projects)
    .values({
      gameId,
      parentProjectId: rootId,
      slug: `search-low-${run}`,
      name: `${prefix} Low Fork`,
      summary: "Fork whose originality is below 2.5.",
      type: "decomp",
      isOpenSource: true,
      hasCiBuilds: true,
    })
    .returning();
  lowForkId = lowFork!.id;

  const [highFork] = await db()
    .insert(projects)
    .values({
      gameId,
      parentProjectId: rootId,
      slug: `search-high-${run}`,
      name: `${prefix} High Fork`,
      summary: "Fork whose originality is at or above 2.5.",
      type: "decomp",
      isOpenSource: true,
      hasCiBuilds: true,
    })
    .returning();
  highForkId = highFork!.id;

  await db()
    .insert(projectScoreSummaries)
    .values([
      { projectId: rootId, weightedOriginality: 2.0 },
      { projectId: lowForkId, weightedOriginality: 2.4 },
      { projectId: highForkId, weightedOriginality: 2.5 },
    ]);
});

afterAll(async () => {
  if (gameId) await db().delete(games).where(eq(games.id, gameId));
  await sql().end();
});

describe("hide low-originality forks", () => {
  it("returns the low-originality root and the high-originality fork, and omits the low-originality fork", async () => {
    const unfiltered = await searchProjects({
      q: prefix,
      type: [],
      os: [],
      hideLowOriginality: false,
      limit: 24,
    });
    expect(unfiltered.map((r) => r.id).sort()).toEqual([rootId, lowForkId, highForkId].sort());

    const results = await searchProjects({
      q: prefix,
      type: [],
      os: [],
      hideLowOriginality: true,
      limit: 24,
    });
    const ids = results.map((r) => r.id);
    expect(ids).toContain(rootId);
    expect(ids).toContain(highForkId);
    expect(ids).not.toContain(lowForkId);
  });
});
