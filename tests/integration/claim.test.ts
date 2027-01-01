import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { accounts, games, projectReleases, projects, reviews, users, type VerificationTier } from "@db/schema";
import { db, sql } from "@/lib/db";
import { redis } from "@/lib/redis";
import {
  claimProject,
  createProject,
  loadActor,
  MutationError,
  submitReview,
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

/** Creates a user plus a linked account whose login deliberately differs from the username. */
async function makeUser(
  name: string,
  tier: VerificationTier,
  provider: string | null = null,
  opts: { username?: string; login?: string } = {},
): Promise<Actor> {
  const [u] = await db()
    .insert(users)
    .values({
      username: (opts.username ?? `${name}_${run}`).slice(0, 32),
      tier,
      oauthProvider: provider,
      oauthProviderId: provider ? `it-${name}-${run}` : null,
      oauthAccountCreatedAt: new Date(Date.now() - 400 * 86_400_000),
    })
    .returning();
  userIds.push(u!.id);
  if (provider) {
    await db().insert(accounts).values({
      userId: u!.id,
      type: "oauth",
      provider,
      providerAccountId: `it-${name}-${run}`,
      login: opts.login ?? `${name}-${run}`,
    });
  }
  return (await loadActor(db(), u!.id))!;
}

const projectInput = (slug: string, repoUrl: string) => ({
  gameId,
  slug,
  name: `Project ${slug}`,
  summary: "Claim flow integration test project.",
  type: "mod" as const,
  repoUrl,
  isOpenSource: true,
  isAssetFree: true,
  aiAssistedTag: false,
});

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

let submitter: Actor;
let owner: Actor;
let stranger: Actor;
let reviewer: Actor;

beforeAll(async () => {
  const [g] = await db()
    .insert(games)
    .values({ slug: `it-claim-game-${run}`, title: `Claim Fighter ${run}`, originalPlatform: "Arcade" })
    .returning();
  gameId = g!.id;
  submitter = await makeUser("clmsub", "tier_1_community", "discord");
  owner = await makeUser("clmown", "tier_2_developer", "github");
  stranger = await makeUser("clmstr", "tier_2_developer", "github");
  reviewer = await makeUser("clmrev", "tier_1_community", "discord");
});

afterAll(async () => {
  await db().delete(games).where(eq(games.id, gameId));
  if (userIds.length) await db().delete(users).where(inArray(users.id, userIds));
  await sql().end();
  redis().disconnect();
});

describe("claiming an unclaimed project", () => {
  it("lets the linked GitHub owner claim, sets maintainer, raises tier, and enqueues recalc", async () => {
    const project = await createProject(
      db(),
      submitter,
      projectInput(`it-claim-${run}`, `https://github.com/${owner.forgeLogins.github}/claim-me`),
      hooks,
    );
    expect(project.maintainerUserId).toBeNull();
    changedProjects.length = 0;

    const claimed = await claimProject(db(), owner, project.id, hooks);
    expect(claimed.maintainerUserId).toBe(owner.id);
    expect(changedProjects).toContain(project.id);
    const refreshed = await loadActor(db(), owner.id);
    expect(refreshed?.tier).toBe("tier_3_maintainer");
    owner = refreshed!;
  });

  it("rejects a different user with 403", async () => {
    const project = await createProject(
      db(),
      submitter,
      projectInput(`it-claim-403-${run}`, `https://github.com/${owner.forgeLogins.github}/not-yours`),
      hooks,
    );
    await expectMutationError(claimProject(db(), stranger, project.id, hooks), 403);
    const [row] = await db().select().from(projects).where(eq(projects.id, project.id));
    expect(row?.maintainerUserId).toBeNull();
  });

  it("rejects a second claim with 409", async () => {
    const [project] = await db().select().from(projects).where(eq(projects.slug, `it-claim-${run}`));
    await expectMutationError(claimProject(db(), owner, project!.id, hooks), 409);
  });

  it("rejects a Codeberg repo with 403", async () => {
    const project = await createProject(
      db(),
      submitter,
      projectInput(`it-claim-cb-${run}`, `https://codeberg.org/${owner.forgeLogins.github}/port`),
      hooks,
    );
    expect(project.maintainerUserId).toBeNull();
    await expectMutationError(claimProject(db(), owner, project.id, hooks), 403);
  });

  it("leaves a pre-claim review weight unchanged until recalc, then excludes the new maintainer", async () => {
    const project = await createProject(
      db(),
      submitter,
      projectInput(`it-claim-wt-${run}`, `https://github.com/${owner.forgeLogins.github}/weight`),
      hooks,
    );
    const [release] = await db()
      .insert(projectReleases)
      .values({ projectId: project.id, versionTag: "v1", isLatest: true })
      .returning();

    const ownerReview = await submitReview(db(), owner, reviewInput(release!.id), hooks);
    expect(ownerReview.baseWeight).toBeGreaterThan(0);
    await submitReview(db(), reviewer, reviewInput(release!.id), hooks);

    const before = await recalculateProject(db(), project.id);
    expect(before?.totalReviews).toBe(2);

    await claimProject(db(), owner, project.id, hooks);
    const [stored] = await db().select().from(reviews).where(eq(reviews.id, ownerReview.id));
    expect(stored?.baseWeight).toBe(ownerReview.baseWeight);

    const after = await recalculateProject(db(), project.id);
    expect(after?.totalReviews).toBe(1);
  });
});
