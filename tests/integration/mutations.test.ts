import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { accounts, games, moderationActions, projects, securityReports, users, type VerificationTier } from "@db/schema";
import { db, sql } from "@/lib/db";
import { redis } from "@/lib/redis";
import { rateLimit } from "@/lib/rateLimit";
import { applySignIn } from "@/lib/auth/applySignIn";
import {
  actorOwnsRepo,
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
import { moderateSecurityReport } from "@/lib/services/moderation";
import { CLEAN_SCAN_NOTE, resolveThreatsAfterCleanScan } from "@/lib/services/releases";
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
  if (provider) await linkAccount(u!.id, provider, `it-${name}-${run}`, opts.login ?? `${name}-${run}`);
  return (await loadActor(db(), u!.id))!;
}

async function linkAccount(userId: string, provider: string, providerAccountId: string, login: string) {
  await db().insert(accounts).values({ userId, type: "oauth", provider, providerAccountId, login });
}

const projectInput = (slug: string, repoUrl: string) => ({
  gameId,
  slug,
  name: `Project ${slug}`,
  summary: "Ownership verification test project.",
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

let maintainer: Actor;
let dev: Actor;
let community: Actor;
let unverified: Actor;
let moderator: Actor;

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
  const mod = await makeUser("itmod", "tier_2_developer", "github");
  await db().update(users).set({ role: "moderator" }).where(eq(users.id, mod.id));
  moderator = (await loadActor(db(), mod.id))!;
});

afterAll(async () => {
  await db().delete(games).where(eq(games.id, gameId));
  if (userIds.length) {
    await db().delete(moderationActions).where(inArray(moderationActions.actorId, userIds));
    await db().delete(users).where(inArray(users.id, userIds));
  }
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
        repoUrl: `https://github.com/${maintainer.forgeLogins.github}/root`,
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
        repoUrl: `https://github.com/another-owner-${run}/repo`,
        isOpenSource: true,
        isAssetFree: true,
        aiAssistedTag: false,
      },
      hooks,
    );
    expect(project.maintainerUserId).toBeNull();
  });
});

describe("ownership is verified against stored forge logins, not usernames", () => {
  const ownerLogin = `rin-${run}`;

  it("ignores a Steam user who squats the owner's name, and accepts the real GitHub owner", async () => {
    const squatter = await makeUser("itsquat", "tier_1_community", "steam", { username: ownerLogin, login: ownerLogin });
    const squatted = await createProject(
      db(),
      squatter,
      projectInput(`it-squat-${run}`, `https://github.com/${ownerLogin}/recomp`),
      hooks,
    );
    expect(squatted.maintainerUserId).toBeNull();

    const owner = await makeUser("itowner", "tier_2_developer", "github", {
      username: `rin_ab12_${run}`,
      login: ownerLogin,
    });
    const owned = await createProject(
      db(),
      owner,
      projectInput(`it-owned-${run}`, `https://github.com/${ownerLogin}/recomp-two`),
      hooks,
    );
    expect(owned.maintainerUserId).toBe(owner.id);
  });

  it("lets a Steam-first user claim repos after linking GitHub", async () => {
    const login = `steamfirst-${run}`;
    const steamUser = await makeUser("itsteam1st", "tier_1_community", "steam");
    const before = await createProject(
      db(),
      steamUser,
      projectInput(`it-pre-link-${run}`, `https://github.com/${login}/one`),
      hooks,
    );
    expect(before.maintainerUserId).toBeNull();

    await linkAccount(steamUser.id, "github", `it-gh-${run}`, login);
    const linked = (await loadActor(db(), steamUser.id))!;
    expect(linked.oauthProvider).toBe("steam");
    expect(linked.forgeLogins).toEqual({ github: login });
    const after = await createProject(
      db(),
      linked,
      projectInput(`it-post-link-${run}`, `https://github.com/${login}/two`),
      hooks,
    );
    expect(after.maintainerUserId).toBe(steamUser.id);
  });

  it("refreshes the stored login on sign-in so forge renames are honored", async () => {
    const githubId = 98_000_000 + Math.floor(Math.random() * 1e6);
    const renamed = await makeUser("itrename", "tier_2_developer");
    await linkAccount(renamed.id, "github", String(githubId), `old-name-${run}`);
    await applySignIn(db(), renamed.id, "github", { id: githubId, login: `New-Name-${run}`, public_repos: 3 }, undefined);
    const actor = (await loadActor(db(), renamed.id))!;
    expect(actor.forgeLogins.github).toBe(`New-Name-${run}`);
    expect(actorOwnsRepo(actor, `https://github.com/new-name-${run}/x`)).toBe(true);
    expect(actorOwnsRepo(actor, `https://github.com/old-name-${run}/x`)).toBe(false);
  });
});

describe("releases, reviews, and security flags", () => {
  let projectId: string;
  let v1: string;
  let v2Id: string;
  let reportId: string;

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
    reportId = created.id;
  });

  it("only lets an unconflicted moderator review a report", async () => {
    const verify = { reportId, status: "verified_threat" as const };
    await expectMutationError(moderateSecurityReport(db(), community, verify, hooks), 403);
    await expectMutationError(moderateSecurityReport(db(), { ...maintainer, role: "moderator" }, verify, hooks), 403);
    await expectMutationError(moderateSecurityReport(db(), { ...dev, role: "moderator" }, verify, hooks), 403);
    await expectMutationError(
      moderateSecurityReport(db(), moderator, { reportId, status: "resolved_in_newer_release" }, hooks),
      409,
    );
    await expectMutationError(
      moderateSecurityReport(db(), moderator, { reportId: randomUUID(), status: "false_positive" }, hooks),
      404,
    );
  });

  it("verified threats crush the STI and survive a new release", async () => {
    const before = await recalculateProject(db(), projectId);
    changedProjects.length = 0;
    const row = await moderateSecurityReport(
      db(),
      moderator,
      { reportId, status: "verified_threat", note: "Sandbox shows a startup-folder dropper." },
      hooks,
    );
    expect(row.moderatedBy).toBe(moderator.id);
    expect(row.moderatorNote).toBe("Sandbox shows a startup-folder dropper.");
    expect(changedProjects).toContain(projectId);
    await expectMutationError(moderateSecurityReport(db(), moderator, { reportId, status: "verified_threat" }, hooks), 409);

    const flagged = await recalculateProject(db(), projectId);
    expect(flagged!.securityTrustIndex).toBeLessThan(30);
    expect(flagged!.securityTrustIndex).toBeLessThan(before!.securityTrustIndex);

    const v2 = await publishProjectRelease(db(), maintainer, { projectId, versionTag: "v2" }, hooks);
    v2Id = v2.id;
    const [flag] = await db().select().from(securityReports).where(eq(securityReports.id, reportId));
    expect(flag!.status).toBe("verified_threat");
    const afterRelease = await recalculateProject(db(), projectId);
    expect(afterRelease!.securityTrustIndex).toBe(flagged!.securityTrustIndex);
  });

  it("a clean scan of the newer release resolves threats on older releases", async () => {
    const flagged = await recalculateProject(db(), projectId);
    expect(await resolveThreatsAfterCleanScan(db(), projectId, v1)).toBe(0);
    expect(await resolveThreatsAfterCleanScan(db(), projectId, v2Id)).toBe(1);
    const [flag] = await db().select().from(securityReports).where(eq(securityReports.id, reportId));
    expect(flag!.status).toBe("resolved_in_newer_release");
    expect(flag!.moderatorNote).toBe(CLEAN_SCAN_NOTE);
    const recovered = await recalculateProject(db(), projectId);
    expect(recovered!.securityTrustIndex).toBeGreaterThan(flagged!.securityTrustIndex);
  });

  it("lets moderators dismiss pending reports and correct verified ones", async () => {
    const baseline = (await recalculateProject(db(), projectId))!.securityTrustIndex;
    const report = {
      releaseId: v2Id,
      behaviorCategory: "unauthorized_network" as const,
      evidenceUrl: "https://any.run/report/abc",
      description: "Phones home to an unknown host on every launch.",
    };
    const dismissed = await submitSecurityReport(db(), community, report, hooks);
    await moderateSecurityReport(db(), moderator, { reportId: dismissed.id, status: "false_positive" }, hooks);
    expect((await recalculateProject(db(), projectId))!.securityTrustIndex).toBe(baseline);

    const corrected = await submitSecurityReport(db(), community, report, hooks);
    await moderateSecurityReport(db(), moderator, { reportId: corrected.id, status: "verified_threat" }, hooks);
    expect((await recalculateProject(db(), projectId))!.securityTrustIndex).toBeLessThan(baseline);
    await moderateSecurityReport(db(), moderator, { reportId: corrected.id, status: "false_positive" }, hooks);
    expect((await recalculateProject(db(), projectId))!.securityTrustIndex).toBe(baseline);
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
