import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { games, projectReleases, reviews, users, type VerificationTier } from "@db/schema";
import { db, sql } from "@/lib/db";
import { redis } from "@/lib/redis";
import {
  createProject,
  loadActor,
  MutationError,
  setReviewHelpful,
  submitReview,
  type Actor,
  type MutationHooks,
} from "@/lib/services/mutations";

const run = randomBytes(3).toString("hex");
const changedProjects: string[] = [];
const hooks: MutationHooks = {
  skipRateLimit: true,
  onProjectChanged: async (id) => {
    changedProjects.push(id);
  },
};

let gameId: string;
const userIds: string[] = [];

async function makeUser(name: string, tier: VerificationTier): Promise<Actor> {
  const [u] = await db()
    .insert(users)
    .values({
      username: `${name}_${run}`.slice(0, 32),
      tier,
      oauthAccountCreatedAt: new Date(Date.now() - 400 * 86_400_000),
    })
    .returning();
  userIds.push(u!.id);
  return (await loadActor(db(), u!.id))!;
}

const expectMutationError = async (p: Promise<unknown>, status: number) => {
  await expect(p).rejects.toBeInstanceOf(MutationError);
  await p.catch((e: MutationError) => expect(e.status).toBe(status));
};

const reviewInput = (releaseId: string) => ({
  releaseId,
  os: "linux_steamos" as const,
  arch: "x86_64" as const,
  performanceScore: 4.5,
  originalityScore: 4,
  completenessScore: 4,
  setupEaseScore: 3.5,
  tags: ["60fps" as const],
});

let author: Actor;
let voter: Actor;
let reviewId: string;
let projectId: string;
let removedReviewId: string;

beforeAll(async () => {
  const [g] = await db()
    .insert(games)
    .values({ slug: `it-vote-game-${run}`, title: `Vote Fighter ${run}`, originalPlatform: "Arcade" })
    .returning();
  gameId = g!.id;
  author = await makeUser("voteauth", "tier_1_community");
  voter = await makeUser("voteusr", "tier_1_community");
  const submitter = await makeUser("votesub", "tier_1_community");

  const project = await createProject(
    db(),
    submitter,
    {
      gameId,
      slug: `it-vote-${run}`,
      name: "Vote project",
      summary: "Helpful vote integration test project.",
      type: "mod",
      isOpenSource: false,
      isAssetFree: true,
      aiAssistedTag: false,
    },
    hooks,
  );
  projectId = project.id;

  const [release] = await db()
    .insert(projectReleases)
    .values({ projectId: project.id, versionTag: "v1", isLatest: true })
    .returning();

  const review = await submitReview(db(), author, reviewInput(release!.id), hooks);
  reviewId = review.id;

  const removed = await submitReview(db(), voter, reviewInput(release!.id), hooks);
  removedReviewId = removed.id;
  await db().update(reviews).set({ removedAt: new Date() }).where(eq(reviews.id, removedReviewId));
});

afterAll(async () => {
  await db().delete(games).where(eq(games.id, gameId));
  if (userIds.length) await db().delete(users).where(inArray(users.id, userIds));
  await sql().end();
  redis().disconnect();
});

describe("helpful votes", () => {
  it("increments helpful_upvotes to 1 and calls onProjectChanged", async () => {
    changedProjects.length = 0;
    await setReviewHelpful(db(), voter, { reviewId, helpful: true }, hooks);
    const [row] = await db().select().from(reviews).where(eq(reviews.id, reviewId));
    expect(row?.helpfulUpvotes).toBe(1);
    expect(changedProjects).toContain(projectId);
  });

  it("keeps the count at 1 when the same user votes again", async () => {
    await setReviewHelpful(db(), voter, { reviewId, helpful: true }, hooks);
    const [row] = await db().select().from(reviews).where(eq(reviews.id, reviewId));
    expect(row?.helpfulUpvotes).toBe(1);
  });

  it("returns the count to 0 when helpful is false", async () => {
    await setReviewHelpful(db(), voter, { reviewId, helpful: false }, hooks);
    const [row] = await db().select().from(reviews).where(eq(reviews.id, reviewId));
    expect(row?.helpfulUpvotes).toBe(0);
  });

  it("rejects a vote on your own review with 403", async () => {
    await expectMutationError(setReviewHelpful(db(), author, { reviewId, helpful: true }, hooks), 403);
    const [row] = await db().select().from(reviews).where(eq(reviews.id, reviewId));
    expect(row?.helpfulUpvotes).toBe(0);
  });

  it("rejects a vote on a removed review with 404", async () => {
    await expectMutationError(setReviewHelpful(db(), author, { reviewId: removedReviewId, helpful: true }, hooks), 404);
  });
});
