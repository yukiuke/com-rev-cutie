import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import {
  games,
  ipBans,
  moderationActions,
  moderationFlags,
  projectReleases,
  projects,
  projectScoreSummaries,
  reviews,
  sessions,
  siteSettings,
  userBans,
  userIpEvents,
  users,
  type UserRole,
  type VerificationTier,
} from "@db/schema";
import { createDatabaseSession } from "@/lib/auth/session";
import { db, sql } from "@/lib/db";
import { redis } from "@/lib/redis";
import { findIpBan, purgeIpEvents } from "@/lib/services/access";
import {
  banIp,
  banUser,
  createFlags,
  moderateSecurityReport,
  previewIpBan,
  purgeReviews,
  removeReviews,
  resolveFlags,
  restoreReviews,
  setUserRole,
  unbanIp,
  unbanUser,
  updateSiteSettings,
} from "@/lib/services/moderation";
import {
  loadActor,
  MutationError,
  submitReview,
  submitSecurityReport,
  type Actor,
  type MutationHooks,
} from "@/lib/services/mutations";
import { assertWritable, invalidateSiteSettings } from "@/lib/settings";
import { banUserSchema, ipBanSchema } from "@/lib/validation/schemas";
import { recalculateProject } from "@/worker/jobs/recalculateScores";

const run = randomBytes(3).toString("hex");
const changedProjects: string[] = [];
const hooks: MutationHooks = {
  skipRateLimit: true,
  onProjectChanged: async (id) => {
    changedProjects.push(id);
  },
};

const userIds: string[] = [];
const ipBanIds: string[] = [];
let gameId: string;
let projectId: string;
let releases: string[] = [];

let admin: Actor;
let admin2: Actor;
let mod: Actor;
let mod2: Actor;
let maintainer: Actor;
let alice: Actor;
let bob: Actor;
let carol: Actor;

async function makeUser(name: string, role: UserRole = "user", tier: VerificationTier = "tier_1_community") {
  const [u] = await db()
    .insert(users)
    .values({
      username: `${name}_${run}`.slice(0, 32),
      tier,
      role,
      oauthAccountCreatedAt: new Date(Date.now() - 400 * 86_400_000),
    })
    .returning();
  userIds.push(u!.id);
  return (await loadActor(db(), u!.id))!;
}

const reload = async (a: Actor) => (await loadActor(db(), a.id))!;

const expectMutationError = async (p: Promise<unknown>, status: number) => {
  await expect(p).rejects.toBeInstanceOf(MutationError);
  await p.catch((e: MutationError) => expect(e.status).toBe(status));
};

const reviewInput = (releaseId: string) => ({
  releaseId,
  os: "windows" as const,
  arch: "x86_64" as const,
  performanceScore: 4,
  originalityScore: 4,
  completenessScore: 4,
  setupEaseScore: 4,
  tags: [],
});

async function auditCount(actorId: string, action: string) {
  const rows = await db()
    .select({ id: moderationActions.id })
    .from(moderationActions)
    .where(and(eq(moderationActions.actorId, actorId), eq(moderationActions.action, action)));
  return rows.length;
}

beforeAll(async () => {
  admin = await makeUser("itadm", "admin");
  admin2 = await makeUser("itadm2", "admin");
  mod = await makeUser("itmodr", "moderator");
  mod2 = await makeUser("itmodr2", "moderator");
  maintainer = await makeUser("itmaint");
  alice = await makeUser("italice");
  bob = await makeUser("itbob");
  carol = await makeUser("itcarol", "user", "tier_0_unverified");

  const [g] = await db()
    .insert(games)
    .values({ slug: `it-mod-game-${run}`, title: `Moderation Fighter ${run}`, originalPlatform: "Arcade" })
    .returning();
  gameId = g!.id;
  const [p] = await db()
    .insert(projects)
    .values({
      gameId,
      slug: `it-mod-${run}`,
      name: `Moderated ${run}`,
      summary: "Project used by moderation tests.",
      type: "mod",
      maintainerUserId: maintainer.id,
    })
    .returning();
  projectId = p!.id;
  await db().insert(projectScoreSummaries).values({ projectId });
  const rels = await db()
    .insert(projectReleases)
    .values(["v1", "v2", "v3", "v4"].map((versionTag) => ({ projectId, versionTag })))
    .returning({ id: projectReleases.id });
  releases = rels.map((r) => r.id);
});

afterAll(async () => {
  await db().delete(siteSettings);
  invalidateSiteSettings();
  if (ipBanIds.length) await db().delete(ipBans).where(inArray(ipBans.id, ipBanIds));
  if (userIds.length) {
    await db().delete(moderationActions).where(inArray(moderationActions.actorId, userIds));
    await db().delete(moderationFlags).where(inArray(moderationFlags.createdBy, userIds));
  }
  await db().delete(games).where(eq(games.id, gameId));
  if (userIds.length) await db().delete(users).where(inArray(users.id, userIds));
  await sql().end();
  redis().disconnect();
});

describe("review removal", () => {
  let aliceReview: string;
  let modReview: string;
  let maintainerReview: string;

  beforeAll(async () => {
    aliceReview = (await submitReview(db(), alice, reviewInput(releases[0]!), hooks)).id;
    modReview = (await submitReview(db(), mod, reviewInput(releases[0]!), hooks)).id;
    maintainerReview = (await submitReview(db(), bob, reviewInput(releases[1]!), hooks)).id;
  });

  it("is staff-only", async () => {
    await expectMutationError(removeReviews(db(), bob, { reviewIds: [aliceReview], reason: "spam" }, hooks), 403);
  });

  it("blocks moderating your own review or a project you maintain", async () => {
    await expectMutationError(removeReviews(db(), mod, { reviewIds: [modReview], reason: "self" }, hooks), 403);
    const maintainingMod = { ...maintainer, role: "moderator" as const };
    await expectMutationError(removeReviews(db(), maintainingMod, { reviewIds: [aliceReview], reason: "x" }, hooks), 403);
  });

  it("hides removed reviews from scoring, and restoring brings them back", async () => {
    const before = (await recalculateProject(db(), projectId))!.totalReviews;
    changedProjects.length = 0;
    expect(await removeReviews(db(), mod, { reviewIds: [aliceReview], reason: "Off-topic rant" }, hooks)).toBe(1);
    expect(changedProjects).toContain(projectId);
    expect((await recalculateProject(db(), projectId))!.totalReviews).toBe(before - 1);

    const [row] = await db().select().from(reviews).where(eq(reviews.id, aliceReview));
    expect(row!.removedBy).toBe(mod.id);
    expect(row!.removalReason).toBe("Off-topic rant");
    expect(await removeReviews(db(), mod2, { reviewIds: [aliceReview], reason: "again" }, hooks)).toBe(0);

    changedProjects.length = 0;
    expect(await restoreReviews(db(), mod2, { reviewIds: [aliceReview] }, hooks)).toBe(1);
    expect(changedProjects).toContain(projectId);
    expect((await recalculateProject(db(), projectId))!.totalReviews).toBe(before);
    expect(await auditCount(mod.id, "review.remove")).toBe(1);
    expect(await auditCount(mod2.id, "review.restore")).toBe(1);
  });

  it("only admins can purge, and the audit log keeps a snapshot", async () => {
    await expectMutationError(purgeReviews(db(), mod, { reviewIds: [maintainerReview] }, hooks), 403);
    await createFlags(db(), mod, { targetType: "review", targetIds: [maintainerReview], note: "check this" });
    expect(await purgeReviews(db(), admin, { reviewIds: [maintainerReview] }, hooks)).toBe(1);
    expect(await db().select().from(reviews).where(eq(reviews.id, maintainerReview))).toHaveLength(0);
    const [entry] = await db()
      .select()
      .from(moderationActions)
      .where(and(eq(moderationActions.action, "review.purge"), eq(moderationActions.targetId, maintainerReview)));
    expect((entry!.metadata as { snapshot: { id: string } }).snapshot.id).toBe(maintainerReview);
    const [flag] = await db().select().from(moderationFlags).where(eq(moderationFlags.targetId, maintainerReview));
    expect(flag!.status).toBe("resolved");
  });
});

describe("flags", () => {
  it("runs the full lifecycle with notes", async () => {
    await expectMutationError(createFlags(db(), bob, { targetType: "user", targetIds: [alice.id] }), 403);
    await expectMutationError(createFlags(db(), mod, { targetType: "user", targetIds: [mod.id] }), 403);
    await expectMutationError(createFlags(db(), mod, { targetType: "user", targetIds: [crypto.randomUUID()] }), 404);

    expect(await createFlags(db(), mod, { targetType: "user", targetIds: [alice.id, bob.id], note: "Possible sock puppets" })).toBe(2);
    const flags = await db().select().from(moderationFlags).where(eq(moderationFlags.createdBy, mod.id));
    const aliceFlag = flags.find((f) => f.targetId === alice.id)!;
    expect(aliceFlag.status).toBe("open");
    expect(aliceFlag.note).toBe("Possible sock puppets");

    expect(await resolveFlags(db(), mod2, { flagIds: [aliceFlag.id], status: "dismissed", note: "Different people" })).toBe(1);
    expect(await resolveFlags(db(), mod2, { flagIds: [aliceFlag.id], status: "resolved" })).toBe(0);
    const [after] = await db().select().from(moderationFlags).where(eq(moderationFlags.id, aliceFlag.id));
    expect(after!.status).toBe("dismissed");
    expect(after!.resolvedBy).toBe(mod2.id);
    expect(await auditCount(mod.id, "flag.create")).toBeGreaterThanOrEqual(2);
    expect(await auditCount(mod2.id, "flag.dismiss")).toBe(1);
  });

  it("can flag security reports", async () => {
    const report = await submitSecurityReport(
      db(),
      alice,
      {
        releaseId: releases[0]!,
        behaviorCategory: "unauthorized_network",
        evidenceUrl: "https://any.run/report/xyz",
        description: "Opens a socket to an unknown host on launch.",
      },
      hooks,
    );
    expect(await createFlags(db(), mod, { targetType: "security_report", targetIds: [report.id] })).toBe(1);
  });
});

describe("user bans", () => {
  it("bans, signs out, blocks writes, and optionally removes reviews", async () => {
    const review = await submitReview(db(), carol, reviewInput(releases[2]!), hooks);
    await createDatabaseSession(db(), carol.id);

    changedProjects.length = 0;
    const input = banUserSchema.parse({ userId: carol.id, reason: "Brigading", duration: "7d", removeReviews: true });
    const { removedReviews } = await banUser(db(), mod, input, hooks);
    expect(removedReviews).toBe(1);
    expect(changedProjects).toContain(projectId);
    expect(await db().select().from(sessions).where(eq(sessions.userId, carol.id))).toHaveLength(0);
    const [r] = await db().select().from(reviews).where(eq(reviews.id, review.id));
    expect(r!.removedAt).not.toBeNull();

    const banned = await reload(carol);
    expect(banned.activeBan?.reason).toBe("Brigading");
    await expectMutationError(submitReview(db(), banned, reviewInput(releases[3]!), hooks), 403);

    await unbanUser(db(), mod, { userId: carol.id });
    const free = await reload(carol);
    expect(free.activeBan).toBeNull();
    await expectMutationError(unbanUser(db(), mod, { userId: carol.id }), 409);
    expect(await auditCount(mod.id, "user.ban")).toBe(1);
    expect(await auditCount(mod.id, "user.unban")).toBe(1);
  });

  it("ignores expired bans", async () => {
    await db().insert(userBans).values({ userId: bob.id, reason: "old", expiresAt: new Date(Date.now() - 1000) });
    expect((await reload(bob)).activeBan).toBeNull();
  });

  it("keeps staff bans for admins and blocks self-bans", async () => {
    const perm = banUserSchema.parse({ userId: mod2.id, reason: "Abuse of tools", duration: "permanent" });
    await expectMutationError(banUser(db(), mod, perm, hooks), 403);
    await expectMutationError(banUser(db(), mod, { ...perm, userId: mod.id }, hooks), 403);
    await banUser(db(), admin, perm, hooks);
    const banned = await reload(mod2);
    expect(banned.activeBan?.expiresAt).toBeNull();
    await expectMutationError(removeReviews(db(), banned, { reviewIds: [crypto.randomUUID()], reason: "x" }, hooks), 403);
    await unbanUser(db(), admin, { userId: mod2.id });
  });
});

describe("roles", () => {
  it("only admins grant roles, and nobody changes their own", async () => {
    await expectMutationError(setUserRole(db(), mod, { userId: bob.id, role: "moderator" }), 403);
    await expectMutationError(setUserRole(db(), admin, { userId: admin.id, role: "user" }), 403);
    await createDatabaseSession(db(), bob.id);
    expect(await setUserRole(db(), admin, { userId: bob.id, role: "moderator" })).toBe("moderator");
    expect((await reload(bob)).role).toBe("moderator");
    expect(await setUserRole(db(), admin, { userId: bob.id, role: "user" })).toBe("user");
    expect(await db().select().from(sessions).where(eq(sessions.userId, bob.id))).toHaveLength(0);
    expect(await auditCount(admin.id, "role.set")).toBe(2);
  });

  it("never demotes the last admin", async () => {
    const otherAdmins = await db().select({ id: users.id }).from(users).where(eq(users.role, "admin"));
    const keep = new Set([admin.id, admin2.id]);
    const outside = otherAdmins.filter((a) => !keep.has(a.id)).map((a) => a.id);
    // Only meaningful when these test admins are the only ones; skip otherwise.
    if (outside.length > 0) return;
    await db().update(users).set({ role: "user" }).where(eq(users.id, admin.id));
    await expectMutationError(setUserRole(db(), admin, { userId: admin2.id, role: "user" }), 409);
    await db().update(users).set({ role: "admin" }).where(eq(users.id, admin.id));
  });
});

describe("IP bans", () => {
  it("matches CIDR ranges, honors expiry and revocation, and is admin-only", async () => {
    const input = ipBanSchema.parse({ cidr: "203.0.113.77/24", reason: "Ban evasion", duration: "30d" });
    await expectMutationError(banIp(db(), mod, input), 403);
    const ban = await banIp(db(), admin, input);
    ipBanIds.push(ban.id);
    expect(ban.cidr).toBe("203.0.113.0/24");

    expect(await findIpBan(db(), "203.0.113.9")).not.toBeNull();
    expect(await findIpBan(db(), "203.0.114.9")).toBeNull();
    expect(await findIpBan(db(), null)).toBeNull();

    await unbanIp(db(), admin, { banId: ban.id });
    expect(await findIpBan(db(), "203.0.113.9")).toBeNull();
    await expectMutationError(unbanIp(db(), admin, { banId: ban.id }), 409);

    const [expired] = await db()
      .insert(ipBans)
      .values({ cidr: "198.51.100.0/24", reason: "old", expiresAt: new Date(Date.now() - 1000) })
      .returning();
    ipBanIds.push(expired!.id);
    expect(await findIpBan(db(), "198.51.100.5")).toBeNull();
    expect(await auditCount(admin.id, "ip.ban")).toBe(1);
    expect(await auditCount(admin.id, "ip.unban")).toBe(1);
  });

  it("refuses ranges that contain the admin's own IP", async () => {
    const input = ipBanSchema.parse({ cidr: "192.0.2.0/24", reason: "test", duration: "1d" });
    await expectMutationError(banIp(db(), { ...admin, ip: "192.0.2.55" }, input), 400);
  });

  it("records IPs on writes and previews who a range affects", async () => {
    await submitReview(db(), { ...alice, ip: "192.0.2.10" }, reviewInput(releases[3]!), hooks);
    const [event] = await db().select().from(userIpEvents).where(eq(userIpEvents.userId, alice.id));
    expect(event!.ip).toBe("192.0.2.10");
    expect(event!.event).toBe("review");

    await expectMutationError(previewIpBan(db(), mod, "192.0.2.0/24"), 403);
    const preview = await previewIpBan(db(), { ...admin, ip: "192.0.2.99" }, "192.0.2.0/24");
    expect(preview.users.map((u) => u.id)).toContain(alice.id);
    expect(preview.includesYou).toBe(true);

    await db()
      .update(userIpEvents)
      .set({ createdAt: new Date(Date.now() - 100 * 86_400_000) })
      .where(eq(userIpEvents.userId, alice.id));
    expect(await purgeIpEvents(db(), 90)).toBeGreaterThanOrEqual(1);
    expect(await db().select().from(userIpEvents).where(eq(userIpEvents.userId, alice.id))).toHaveLength(0);
  });
});

describe("site settings", () => {
  it("are admin-only, audited, and enforced", async () => {
    await expectMutationError(updateSiteSettings(db(), mod, { readOnlyMode: true }), 403);
    const saved = await updateSiteSettings(db(), admin, { readOnlyMode: true, minReviewTier: "tier_1_community" });
    expect(saved.readOnlyMode).toBe(true);
    expect(await auditCount(admin.id, "settings.update")).toBe(1);

    await expect(assertWritable(alice)).rejects.toBeInstanceOf(MutationError);
    await expect(assertWritable(mod)).resolves.toBeUndefined();

    const unverified = await makeUser("itunv", "user", "tier_0_unverified");
    await expectMutationError(submitReview(db(), unverified, reviewInput(releases[3]!), hooks), 403);

    await updateSiteSettings(db(), admin, { readOnlyMode: false, minReviewTier: "tier_0_unverified" });
    await expect(assertWritable(alice)).resolves.toBeUndefined();
  });
});

describe("security report moderation", () => {
  it("lets only admins reopen a decided report", async () => {
    const report = await submitSecurityReport(
      db(),
      alice,
      {
        releaseId: releases[1]!,
        behaviorCategory: "unauthorized_network",
        evidenceUrl: "https://any.run/report/abc",
        description: "Phones home to an unknown host on every launch.",
      },
      hooks,
    );
    await moderateSecurityReport(db(), mod, { reportId: report.id, status: "false_positive" }, hooks);
    await expectMutationError(moderateSecurityReport(db(), mod, { reportId: report.id, status: "pending_verification" }, hooks), 403);
    const reopened = await moderateSecurityReport(db(), admin, { reportId: report.id, status: "pending_verification", note: "New evidence" }, hooks);
    expect(reopened.status).toBe("pending_verification");
    expect(await auditCount(mod.id, "report.false_positive")).toBe(1);
    expect(await auditCount(admin.id, "report.reopen")).toBe(1);
  });
});
