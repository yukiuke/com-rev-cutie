import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { games, projects, securityReports, users, type VerificationTier } from "@db/schema";
import { db, sql } from "@/lib/db";
import { redis } from "@/lib/redis";
import { rateLimit } from "@/lib/rateLimit";
import { applySignIn } from "@/lib/auth/applySignIn";
import {
  createProject,
  linkForkParent,
  loadActor,
  MutationError,
  publishProjectRelease,
  submitReview,
  submitSecurityReport,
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

async function makeUser(name: string, tier: VerificationTier, provider: string | null = null): Promise<Actor> {
  const [u] = await db()
    .insert(users)
    .values({
      username: `${name}_${run}`.slice(0, 32),
      tier,
      oauthProvider: provider,
      oauthProviderId: provider ? `it-${name}-${run}` : null,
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

let maintainer: Actor;
let dev: Actor;
let community: Actor;
let unverified: Actor;

beforeAll(async () => {
  const [g] = await db()
    .insert(games)
    .values({ slug: `it-game-${run}`, title: `Integration Fighter ${run}`, originalPlatform: "Arcade" })
    .returning();
  gameId = g!.id;
  maintainer = await makeUser("itmaint", "tier_2_developer", "github");
  dev = await makeUser("itdev", "tier_2_developer", "gitlab");
  community = await makeUser("itcomm", "tier_1_community", "discord");
  unverified = await makeUser("itnew", "tier_0_unverified");
});

afterAll(async () => {
  await db().delete(games).where(eq(games.id, gameId));
  if (userIds.length) await db().delete(users).where(inArray(users.id, userIds));
  await sql().end();
  redis().disconnect();
});

describe("project creation and maintainer verification", () => {
  it("rejects unverified users", async () => {
    await expectMutationError(
      createProject(db(), unverified, { gameId, slug: `it-x-${run}`, name: "Nope", summary: "Should not be created.", type: "mod", isOpenSource: false, isAssetFree: true, aiAssistedTag: false }, hooks),
      403,
    );
  });

  it("assigns maintainer and promotes to tier 3 when the repo owner matches the linked GitHub login", async () => {
    const project = await createProject(
      db(),
      maintainer,
      {
        gameId,
        slug: `it-root-${run}`,
        name: "Integration Root",
        summary: "Root project for integration tests.",
        type: "decomp",
        repoUrl: `https://github.com/${maintainer.username}/root`,
        isOpenSource: true,
        isAssetFree: true,
        aiAssistedTag: false,
      },
      hooks,
    );
    expect(project.maintainerUserId).toBe(maintainer.id);
    expect(changedProjects).toContain(project.id);
    const refreshed = await loadActor(db(), maintainer.id);
    expect(refreshed?.tier).toBe("tier_3_maintainer");
    maintainer = refreshed!;
  });

  it("does not grant maintainership for someone else's repo", async () => {
    const project = await createProject(
      db(),
      community,
      {
        gameId,
        slug: `it-other-${run}`,
        name: "Someone Else's Fork",
        summary: "Submitted by a community member.",
        type: "mod",
        repoUrl: "https://github.com/another-owner/repo",
        isOpenSource: true,
        isAssetFree: true,
        aiAssistedTag: false,
      },
      hooks,
    );
    expect(project.maintainerUserId).toBeNull();
  });
});

describe("releases, reviews, and security flags", () => {
  let projectId: string;
  let v1: string;

  beforeAll(async () => {
    const [p] = await db().select().from(projects).where(eq(projects.slug, `it-root-${run}`));
    projectId = p!.id;
  });

  it("only lets the maintainer publish releases", async () => {
    await expectMutationError(publishProjectRelease(db(), dev, { projectId, versionTag: "v1" }, hooks), 403);
    const release = await publishProjectRelease(db(), maintainer, { projectId, versionTag: "v1" }, hooks);
    expect(release.isLatest).toBe(true);
    v1 = release.id;
    await expectMutationError(publishProjectRelease(db(), maintainer, { projectId, versionTag: "v1" }, hooks), 409);
  });

  it("stores reviews with tier weight and enforces one per release per user", async () => {
    const review = await submitReview(db(), dev, reviewInput(v1), hooks);
    expect(review.baseWeight).toBeCloseTo(1.6, 2);
    await expectMutationError(submitReview(db(), dev, reviewInput(v1), hooks), 409);
  });

  it("zero-weights the maintainer's own review", async () => {
    const review = await submitReview(db(), maintainer, { ...reviewInput(v1), performanceScore: 5 }, hooks);
    expect(review.baseWeight).toBe(0);
    const summary = await recalculateProject(db(), projectId);
    expect(summary?.totalReviews).toBe(1);
  });

  it("blocks maintainers from flagging their own project and requires tier 1+", async () => {
    const report = {
      releaseId: v1,
      behaviorCategory: "file_dropper" as const,
      evidenceUrl: "https://www.virustotal.com/gui/file/abc",
      description: "Drops an unsigned helper binary into the startup folder.",
    };
    await expectMutationError(submitSecurityReport(db(), maintainer, report, hooks), 403);
    await expectMutationError(submitSecurityReport(db(), unverified, report, hooks), 403);
    const created = await submitSecurityReport(db(), dev, report, hooks);
    expect(created.reviewerWeight).toBeCloseTo(2.0, 2);
    expect(created.status).toBe("pending_verification");
  });

  it("verified threats crush the STI, and a new release resolves them", async () => {
    await db().update(securityReports).set({ status: "verified_threat" }).where(eq(securityReports.projectId, projectId));
    const flagged = await recalculateProject(db(), projectId);
    expect(flagged!.securityTrustIndex).toBeLessThan(30);

    await publishProjectRelease(db(), maintainer, { projectId, versionTag: "v2" }, hooks);
    const flags = await db().select().from(securityReports).where(eq(securityReports.projectId, projectId));
    expect(flags.every((f) => f.status === "resolved_in_newer_release")).toBe(true);

    const recovered = await recalculateProject(db(), projectId);
    expect(recovered!.securityTrustIndex).toBeGreaterThan(flagged!.securityTrustIndex);
  });
});

describe("fork lineage", () => {
  it("lets tier 2 link a parent, but rejects cycles", async () => {
    const [root] = await db().select().from(projects).where(eq(projects.slug, `it-root-${run}`));
    const [other] = await db().select().from(projects).where(eq(projects.slug, `it-other-${run}`));
    await expectMutationError(linkForkParent(db(), community, { projectId: other!.id, parentProjectId: root!.id }, hooks), 403);
    const linked = await linkForkParent(db(), dev, { projectId: other!.id, parentProjectId: root!.id }, hooks);
    expect(linked.parentProjectId).toBe(root!.id);
    await expectMutationError(linkForkParent(db(), maintainer, { projectId: root!.id, parentProjectId: other!.id }, hooks), 400);
  });
});

describe("rate limiting", () => {
  it("allows up to the limit within the window, then blocks", async () => {
    const subject = `it-${run}`;
    const rule = { limit: 3, windowMs: 10_000 };
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await rateLimit("submitReview", subject, rule));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
    expect(results[3]!.retryAfterMs).toBeGreaterThan(0);
    await redis().del(`rl:submitReview:${subject}`);
  });
});

describe("sign-in tier assignment", () => {
  it("promotes GitHub users with public repos to developer and never demotes", async () => {
    const fresh = await makeUser("itfresh", "tier_0_unverified");
    await applySignIn(db(), fresh.id, "github", { id: 99_000_000 + Math.floor(Math.random() * 1e6), login: `Fresh-${run}`, created_at: "2015-01-01T00:00:00Z", public_repos: 7 }, undefined);
    let u = await loadActor(db(), fresh.id);
    expect(u?.tier).toBe("tier_2_developer");
    expect(u?.oauthProvider).toBe("github");

    await applySignIn(db(), fresh.id, "discord", { id: "80351110224678912", username: "same-person" }, undefined);
    u = await loadActor(db(), fresh.id);
    expect(u?.tier).toBe("tier_2_developer");
  });

  it("assigns community tier for Discord and dates the account from the snowflake", async () => {
    const d = await makeUser("itdisc", "tier_0_unverified");
    await db().update(users).set({ oauthProvider: null, oauthProviderId: null, oauthAccountCreatedAt: null }).where(eq(users.id, d.id));
    await applySignIn(db(), d.id, "discord", { id: "80351110224678912", username: `disc_${run}` }, undefined);
    const [row] = await db().select().from(users).where(eq(users.id, d.id));
    expect(row?.tier).toBe("tier_1_community");
    expect(row?.oauthAccountCreatedAt?.getUTCFullYear()).toBe(2015);
  });
});
