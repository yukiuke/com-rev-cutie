import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { games, projectReleases, reviews, users, type VerificationTier } from "@db/schema";
import { db, sql } from "@/lib/db";
import { redis } from "@/lib/redis";
import { getProjectDetail } from "@/lib/queries";
import {
  createProject,
  loadActor,
  MutationError,
  setReviewHelpful,
  submitReview,
  updateReview,
  withdrawReview,
  type Actor,
  type MutationHooks,
} from "@/lib/services/mutations";
import { recalculateProject } from "@/worker/jobs/recalculateScores";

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

const editInput = (reviewId: string, performanceScore: number) => ({
  reviewId,
  os: "linux_steamos" as const,
  arch: "x86_64" as const,
  performanceScore,
  originalityScore: 4,
  completenessScore: 4,
  setupEaseScore: 3.5,
  tags: ["60fps" as const],
});

let author: Actor;
let other: Actor;
let voter: Actor;
let projectId: string;
let projectSlug: string;
let releaseId: string;
let reviewId: string;

beforeAll(async () => {
  const [g] = await db()
    .insert(games)
    .values({ slug: `it-life-game-${run}`, title: `Lifecycle Fighter ${run}`, originalPlatform: "Arcade" })
    .returning();
  gameId = g!.id;
  author = await makeUser("lifeauth", "tier_1_community");
  other = await makeUser("lifeoth", "tier_1_community");
  voter = await makeUser("lifevote", "tier_1_community");
  const submitter = await makeUser("lifesub", "tier_1_community");

  projectSlug = `it-life-${run}`;
  const project = await createProject(
    db(),
    submitter,
    {
      gameId,
      slug: projectSlug,
      name: "Lifecycle project",
      summary: "Edit and withdraw integration test project.",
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
  releaseId = release!.id;

  const review = await submitReview(db(), author, reviewInput(releaseId), hooks);
  reviewId = review.id;
});

afterAll(async () => {
  await db().delete(games).where(eq(games.id, gameId));
  if (userIds.length) await db().delete(users).where(inArray(users.id, userIds));
  await sql().end();
  redis().disconnect();
});

describe("edit and withdraw reviews", () => {
  it("lets the author edit performance_score and enqueues recalculation", async () => {
    changedProjects.length = 0;
    const updated = await updateReview(db(), author, editInput(reviewId, 2.5), hooks);
    expect(updated.performanceScore).toBe(2.5);
    expect(updated.releaseId).toBe(releaseId);
    expect(updated.userId).toBe(author.id);
    expect(updated.projectId).toBe(projectId);
    const [row] = await db().select().from(reviews).where(eq(reviews.id, reviewId));
    expect(row?.performanceScore).toBe(2.5);
    expect(row?.releaseId).toBe(releaseId);
    expect(changedProjects).toContain(projectId);
  });

  it("rejects an edit by another user with 403", async () => {
    await expectMutationError(updateReview(db(), other, editInput(reviewId, 1), hooks), 403);
    const [row] = await db().select().from(reviews).where(eq(reviews.id, reviewId));
    expect(row?.performanceScore).toBe(2.5);
  });

  it("withdraws the review, hides it from the wall and scoring, and keeps the unique slot", async () => {
    changedProjects.length = 0;
    const withdrawn = await withdrawReview(db(), author, { reviewId }, hooks);
    expect(withdrawn.withdrawnAt).not.toBeNull();
    expect(withdrawn.removedAt).toBeNull();
    expect(changedProjects).toContain(projectId);

    const [row] = await db().select().from(reviews).where(eq(reviews.id, reviewId));
    expect(row?.withdrawnAt).not.toBeNull();
    expect(row?.removedAt).toBeNull();

    const detail = await getProjectDetail(projectSlug);
    expect(detail?.reviews.some((r) => r.id === reviewId)).toBe(false);

    const summary = await recalculateProject(db(), projectId);
    expect(summary?.totalReviews).toBe(0);

    await expectMutationError(submitReview(db(), author, reviewInput(releaseId), hooks), 409);
  });

  it("rejects editing a withdrawn review with 409", async () => {
    await expectMutationError(updateReview(db(), author, editInput(reviewId, 5), hooks), 409);
  });

  it("rejects a helpful vote on a withdrawn review with 404", async () => {
    await expectMutationError(setReviewHelpful(db(), voter, { reviewId, helpful: true }, hooks), 404);
  });
});
