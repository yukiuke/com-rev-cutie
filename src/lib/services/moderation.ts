import { and, count, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import {
  aiReports,
  ipBans,
  moderationActions,
  moderationFlags,
  projects,
  reviews,
  securityReports,
  sessions,
  siteSettings,
  userBans,
  userIpEvents,
  users,
  type FlagTargetType,
  type SecurityFlagStatus,
  type UserRole,
} from "@db/schema";
import { can, isStaff, type Permission } from "@/lib/auth/permissions";
import type { Database } from "@/lib/db";
import { enqueueRecalculate } from "@/lib/queue/client";
import { invalidateSiteSettings, loadSiteSettings } from "@/lib/settings";
import type {
  BanUserInput,
  FlagInput,
  IpBanInput,
  ModerateAiReportInput,
  ModerateSecurityReportInput,
  RemoveReviewInput,
  ResolveFlagInput,
  SetRoleInput,
  SiteSettings,
} from "@/lib/validation/schemas";
import { activeIpBanWhere } from "./access";
import { activeBanWhere, assertNotBanned, MutationError, type Actor, type MutationHooks } from "./mutations";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export function requirePermission(actor: Actor, perm: Permission): void {
  assertNotBanned(actor);
  if (!can(actor, perm)) throw new MutationError(403, "You don't have permission to do that.");
}

export async function audit(
  tx: Tx | Database,
  actor: Actor,
  entry: {
    action: string;
    targetType: string;
    targetId?: string | null;
    note?: string | null;
    metadata?: Record<string, unknown>;
  },
) {
  await tx.insert(moderationActions).values({
    actorId: actor.id,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId ?? null,
    note: entry.note || null,
    metadata: entry.metadata ?? {},
    ip: actor.ip ?? null,
  });
}

async function recalc(hooks: MutationHooks, projectIds: Iterable<string>) {
  const run = hooks.onProjectChanged ?? enqueueRecalculate;
  for (const id of new Set(projectIds)) await run(id);
}

// ============================================================================
// REVIEWS
// ============================================================================
async function loadReviewTargets(db: Database, actor: Actor, reviewIds: string[]) {
  const rows = await db
    .select({
      id: reviews.id,
      userId: reviews.userId,
      projectId: reviews.projectId,
      removedAt: reviews.removedAt,
      maintainerUserId: projects.maintainerUserId,
    })
    .from(reviews)
    .innerJoin(projects, eq(projects.id, reviews.projectId))
    .where(inArray(reviews.id, reviewIds));
  if (rows.length !== new Set(reviewIds).size) throw new MutationError(404, "One or more reviews were not found.");
  for (const r of rows) {
    if (r.userId === actor.id) throw new MutationError(403, "You can't moderate your own review.");
    if (r.maintainerUserId === actor.id) {
      throw new MutationError(403, "You maintain one of these projects, so another moderator has to handle it.");
    }
  }
  return rows;
}

export async function removeReviews(db: Database, actor: Actor, input: RemoveReviewInput, hooks: MutationHooks = {}) {
  requirePermission(actor, "review.remove");
  await loadReviewTargets(db, actor, input.reviewIds);

  const removed = await db.transaction(async (tx) => {
    const rows = await tx
      .update(reviews)
      .set({ removedAt: new Date(), removedBy: actor.id, removalReason: input.reason })
      .where(and(inArray(reviews.id, input.reviewIds), isNull(reviews.removedAt)))
      .returning({ id: reviews.id, projectId: reviews.projectId, userId: reviews.userId });
    for (const r of rows) {
      await audit(tx, actor, {
        action: "review.remove",
        targetType: "review",
        targetId: r.id,
        note: input.reason,
        metadata: { projectId: r.projectId, authorId: r.userId },
      });
    }
    return rows;
  });

  await recalc(
    hooks,
    removed.map((r) => r.projectId),
  );
  return removed.length;
}

export async function restoreReviews(
  db: Database,
  actor: Actor,
  input: { reviewIds: string[]; note?: string },
  hooks: MutationHooks = {},
) {
  requirePermission(actor, "review.restore");
  await loadReviewTargets(db, actor, input.reviewIds);

  const restored = await db.transaction(async (tx) => {
    const rows = await tx
      .update(reviews)
      .set({ removedAt: null, removedBy: null, removalReason: null })
      .where(and(inArray(reviews.id, input.reviewIds), isNotNull(reviews.removedAt)))
      .returning({ id: reviews.id, projectId: reviews.projectId });
    for (const r of rows) {
      await audit(tx, actor, {
        action: "review.restore",
        targetType: "review",
        targetId: r.id,
        note: input.note,
        metadata: { projectId: r.projectId },
      });
    }
    return rows;
  });

  await recalc(
    hooks,
    restored.map((r) => r.projectId),
  );
  return restored.length;
}

/** Permanent delete; the audit row keeps a full snapshot. */
export async function purgeReviews(
  db: Database,
  actor: Actor,
  input: { reviewIds: string[] },
  hooks: MutationHooks = {},
) {
  requirePermission(actor, "review.purge");
  await loadReviewTargets(db, actor, input.reviewIds);

  const purged = await db.transaction(async (tx) => {
    const rows = await tx.delete(reviews).where(inArray(reviews.id, input.reviewIds)).returning();
    for (const r of rows) {
      await audit(tx, actor, {
        action: "review.purge",
        targetType: "review",
        targetId: r.id,
        metadata: { snapshot: r },
      });
    }
    await tx
      .update(moderationFlags)
      .set({ status: "resolved", resolvedBy: actor.id, resolvedAt: new Date(), resolutionNote: "Review purged." })
      .where(
        and(
          eq(moderationFlags.targetType, "review"),
          inArray(moderationFlags.targetId, input.reviewIds),
          eq(moderationFlags.status, "open"),
        ),
      );
    return rows;
  });

  await recalc(
    hooks,
    purged.map((r) => r.projectId),
  );
  return purged.length;
}

// ============================================================================
// FLAGS
// ============================================================================
async function assertTargetsExist(db: Database, type: FlagTargetType, ids: string[]) {
  const unique = [...new Set(ids)];
  const table = { review: reviews, user: users, security_report: securityReports }[type];
  const [row] = await db.select({ n: count() }).from(table).where(inArray(table.id, unique));
  if ((row?.n ?? 0) !== unique.length) throw new MutationError(404, "One or more flagged items were not found.");
}

export async function createFlags(db: Database, actor: Actor, input: FlagInput) {
  requirePermission(actor, "flag.create");
  if (input.targetType === "user" && input.targetIds.includes(actor.id)) {
    throw new MutationError(403, "You can't flag your own account.");
  }
  await assertTargetsExist(db, input.targetType, input.targetIds);

  return db.transaction(async (tx) => {
    const rows = await tx
      .insert(moderationFlags)
      .values(
        [...new Set(input.targetIds)].map((targetId) => ({
          targetType: input.targetType,
          targetId,
          note: input.note ?? null,
          createdBy: actor.id,
        })),
      )
      .returning({ id: moderationFlags.id, targetId: moderationFlags.targetId });
    for (const f of rows) {
      await audit(tx, actor, {
        action: "flag.create",
        targetType: input.targetType,
        targetId: f.targetId,
        note: input.note,
        metadata: { flagId: f.id },
      });
    }
    return rows.length;
  });
}

export async function resolveFlags(db: Database, actor: Actor, input: ResolveFlagInput) {
  requirePermission(actor, "flag.resolve");
  const flags = await db
    .select({ id: moderationFlags.id, targetType: moderationFlags.targetType, targetId: moderationFlags.targetId })
    .from(moderationFlags)
    .where(inArray(moderationFlags.id, input.flagIds));
  if (flags.length !== new Set(input.flagIds).size) throw new MutationError(404, "One or more flags were not found.");
  if (flags.some((f) => f.targetType === "user" && f.targetId === actor.id)) {
    throw new MutationError(403, "Another moderator has to handle flags on your own account.");
  }

  return db.transaction(async (tx) => {
    const rows = await tx
      .update(moderationFlags)
      .set({ status: input.status, resolvedBy: actor.id, resolvedAt: new Date(), resolutionNote: input.note ?? null })
      .where(and(inArray(moderationFlags.id, input.flagIds), eq(moderationFlags.status, "open")))
      .returning({ id: moderationFlags.id, targetType: moderationFlags.targetType, targetId: moderationFlags.targetId });
    for (const f of rows) {
      await audit(tx, actor, {
        action: input.status === "resolved" ? "flag.resolve" : "flag.dismiss",
        targetType: f.targetType,
        targetId: f.targetId,
        note: input.note,
        metadata: { flagId: f.id },
      });
    }
    return rows.length;
  });
}

// ============================================================================
// USERS: BANS & ROLES
// ============================================================================
async function loadTargetUser(db: Database, actor: Actor, userId: string, what: string) {
  if (userId === actor.id) throw new MutationError(403, `You can't ${what} your own account.`);
  const [target] = await db
    .select({ id: users.id, username: users.username, role: users.role })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!target) throw new MutationError(404, "User not found.");
  return target;
}

export async function banUser(db: Database, actor: Actor, input: BanUserInput, hooks: MutationHooks = {}) {
  requirePermission(actor, "user.ban");
  const target = await loadTargetUser(db, actor, input.userId, "ban");
  if (isStaff(target.role) && !can(actor, "user.ban_staff")) {
    throw new MutationError(403, "Only admins can ban staff accounts.");
  }

  const { ban, removed } = await db.transaction(async (tx) => {
    await tx
      .update(userBans)
      .set({ revokedAt: new Date(), revokedBy: actor.id })
      .where(and(eq(userBans.userId, target.id), activeBanWhere()));
    const [ban] = await tx
      .insert(userBans)
      .values({ userId: target.id, reason: input.reason, createdBy: actor.id, expiresAt: input.expiresAt })
      .returning();
    await tx.delete(sessions).where(eq(sessions.userId, target.id));

    let removed: { id: string; projectId: string }[] = [];
    if (input.removeReviews) {
      removed = await tx
        .update(reviews)
        .set({ removedAt: new Date(), removedBy: actor.id, removalReason: `Author banned: ${input.reason}`.slice(0, 500) })
        .where(and(eq(reviews.userId, target.id), isNull(reviews.removedAt)))
        .returning({ id: reviews.id, projectId: reviews.projectId });
    }
    await audit(tx, actor, {
      action: "user.ban",
      targetType: "user",
      targetId: target.id,
      note: input.reason,
      metadata: {
        banId: ban!.id,
        username: target.username,
        expiresAt: input.expiresAt?.toISOString() ?? null,
        removedReviews: removed.length,
      },
    });
    return { ban: ban!, removed };
  });

  await recalc(
    hooks,
    removed.map((r) => r.projectId),
  );
  return { ban, removedReviews: removed.length };
}

export async function unbanUser(db: Database, actor: Actor, input: { userId: string; note?: string }) {
  requirePermission(actor, "user.ban");
  const target = await loadTargetUser(db, actor, input.userId, "unban");
  if (isStaff(target.role) && !can(actor, "user.ban_staff")) {
    throw new MutationError(403, "Only admins can unban staff accounts.");
  }
  return db.transaction(async (tx) => {
    const rows = await tx
      .update(userBans)
      .set({ revokedAt: new Date(), revokedBy: actor.id })
      .where(and(eq(userBans.userId, target.id), activeBanWhere()))
      .returning({ id: userBans.id });
    if (rows.length === 0) throw new MutationError(409, "This user isn't banned.");
    await audit(tx, actor, {
      action: "user.unban",
      targetType: "user",
      targetId: target.id,
      note: input.note,
      metadata: { username: target.username, banIds: rows.map((r) => r.id) },
    });
    return rows.length;
  });
}

export async function setUserRole(db: Database, actor: Actor, input: SetRoleInput) {
  requirePermission(actor, "role.grant");
  const target = await loadTargetUser(db, actor, input.userId, "change the role of");
  if (target.role === input.role) return target.role;

  return db.transaction(async (tx) => {
    if (target.role === "admin") {
      // Lock admin rows so two concurrent demotions can't remove the last admin.
      const admins = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.role, "admin"))
        .for("update");
      if (admins.length <= 1) throw new MutationError(409, "The last admin can't be demoted.");
    }
    await tx.update(users).set({ role: input.role }).where(eq(users.id, target.id));
    if (!isStaff(input.role)) await tx.delete(sessions).where(eq(sessions.userId, target.id));
    await audit(tx, actor, {
      action: "role.set",
      targetType: "user",
      targetId: target.id,
      metadata: { username: target.username, from: target.role, to: input.role },
    });
    return input.role as UserRole;
  });
}

// ============================================================================
// IP BANS
// ============================================================================
const isInvalidInet = (err: unknown) =>
  typeof err === "object" && err !== null && "code" in err && (err as { code: string }).code === "22P02";

export async function previewIpBan(db: Database, actor: Actor, cidr: string) {
  requirePermission(actor, "ip.view");
  try {
    const rows = await db
      .selectDistinct({ id: users.id, username: users.username, role: users.role })
      .from(userIpEvents)
      .innerJoin(users, eq(users.id, userIpEvents.userId))
      .where(sql`${userIpEvents.ip} <<= network(${cidr}::inet)`)
      .limit(51);
    const selfHit = actor.ip ? (await db.execute(sql`SELECT ${actor.ip}::inet <<= network(${cidr}::inet) AS hit`))[0] : null;
    return {
      users: rows.slice(0, 50),
      more: rows.length > 50,
      includesYou: Boolean((selfHit as { hit?: boolean } | null)?.hit),
    };
  } catch (err) {
    if (isInvalidInet(err)) throw new MutationError(400, "That isn't a valid IP address or range.");
    throw err;
  }
}

export async function banIp(db: Database, actor: Actor, input: IpBanInput) {
  requirePermission(actor, "ip.ban");
  try {
    return await db.transaction(async (tx) => {
      if (actor.ip) {
        const [hit] = await tx.execute<{ hit: boolean }>(
          sql`SELECT ${actor.ip}::inet <<= network(${input.cidr}::inet) AS hit`,
        );
        if (hit?.hit) throw new MutationError(400, "That range includes your own IP address.");
      }
      const [ban] = await tx
        .insert(ipBans)
        .values({
          cidr: sql`network(${input.cidr}::inet)` as unknown as string,
          reason: input.reason,
          createdBy: actor.id,
          expiresAt: input.expiresAt,
        })
        .returning();
      await audit(tx, actor, {
        action: "ip.ban",
        targetType: "ip_ban",
        targetId: ban!.id,
        note: input.reason,
        metadata: { cidr: ban!.cidr, expiresAt: input.expiresAt?.toISOString() ?? null },
      });
      return ban!;
    });
  } catch (err) {
    if (isInvalidInet(err)) throw new MutationError(400, "That isn't a valid IP address or range.");
    throw err;
  }
}

export async function unbanIp(db: Database, actor: Actor, input: { banId: string; note?: string }) {
  requirePermission(actor, "ip.ban");
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(ipBans)
      .set({ revokedAt: new Date(), revokedBy: actor.id })
      .where(and(eq(ipBans.id, input.banId), activeIpBanWhere()))
      .returning();
    if (!row) throw new MutationError(409, "That IP ban isn't active.");
    await audit(tx, actor, {
      action: "ip.unban",
      targetType: "ip_ban",
      targetId: row.id,
      note: input.note,
      metadata: { cidr: row.cidr },
    });
    return row;
  });
}

// ============================================================================
// SITE SETTINGS
// ============================================================================
export async function updateSiteSettings(db: Database, actor: Actor, patch: Partial<SiteSettings>) {
  requirePermission(actor, "settings.edit");
  const before = await loadSiteSettings(db);
  const changes = Object.entries(patch).filter(
    ([k, v]) => v !== undefined && JSON.stringify(before[k as keyof SiteSettings]) !== JSON.stringify(v),
  );
  if (changes.length === 0) return before;

  await db.transaction(async (tx) => {
    for (const [key, value] of changes) {
      await tx
        .insert(siteSettings)
        .values({ key, value, updatedBy: actor.id })
        .onConflictDoUpdate({ target: siteSettings.key, set: { value, updatedBy: actor.id, updatedAt: new Date() } });
    }
    await audit(tx, actor, {
      action: "settings.update",
      targetType: "settings",
      metadata: {
        changes: Object.fromEntries(
          changes.map(([k, v]) => [k, { from: before[k as keyof SiteSettings], to: v }]),
        ),
      },
    });
  });
  invalidateSiteSettings();
  return loadSiteSettings(db);
}

// ============================================================================
// SECURITY REPORTS
// ============================================================================
/** Allowed transitions, keyed by the outcome; values are the statuses it may come from. */
const MODERATION_FROM: Record<ModerateSecurityReportInput["status"], SecurityFlagStatus[]> = {
  verified_threat: ["pending_verification"],
  false_positive: ["pending_verification", "verified_threat"],
  resolved_in_newer_release: ["verified_threat"],
  pending_verification: ["verified_threat", "false_positive", "resolved_in_newer_release"],
};

export async function moderateSecurityReport(
  db: Database,
  actor: Actor,
  input: ModerateSecurityReportInput,
  hooks: MutationHooks = {},
) {
  requirePermission(actor, input.status === "pending_verification" ? "report.reopen" : "report.moderate");

  const [report] = await db
    .select({
      status: securityReports.status,
      reporterId: securityReports.reporterId,
      projectId: securityReports.projectId,
      maintainerUserId: projects.maintainerUserId,
    })
    .from(securityReports)
    .innerJoin(projects, eq(projects.id, securityReports.projectId))
    .where(eq(securityReports.id, input.reportId))
    .limit(1);
  if (!report) throw new MutationError(404, "Report not found.");
  if (report.maintainerUserId === actor.id) {
    throw new MutationError(403, "Maintainers cannot moderate reports against their own project.");
  }
  if (report.reporterId === actor.id) throw new MutationError(403, "You cannot moderate your own report.");

  const from = MODERATION_FROM[input.status];
  if (!from.includes(report.status)) {
    throw new MutationError(
      409,
      `A ${report.status.replace(/_/g, " ")} report can't be marked ${input.status.replace(/_/g, " ")}.`,
    );
  }

  const row = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(securityReports)
      .set({
        status: input.status,
        moderatedBy: actor.id,
        moderatedAt: new Date(),
        moderatorNote: input.note || null,
      })
      .where(and(eq(securityReports.id, input.reportId), eq(securityReports.status, report.status)))
      .returning();
    if (!row) throw new MutationError(409, "Another moderator updated this report first. Reload and try again.");
    await audit(tx, actor, {
      action: input.status === "pending_verification" ? "report.reopen" : `report.${input.status}`,
      targetType: "security_report",
      targetId: row.id,
      note: input.note,
      metadata: { projectId: row.projectId, from: report.status, to: input.status },
    });
    return row;
  });

  await recalc(hooks, [report.projectId]);
  return row;
}

export async function moderateAiReport(db: Database, actor: Actor, input: ModerateAiReportInput) {
  requirePermission(actor, "ai.moderate");

  const [report] = await db
    .select({
      status: aiReports.status,
      reporterId: aiReports.reporterId,
      projectId: aiReports.projectId,
      maintainerUserId: projects.maintainerUserId,
      aiAssistedTag: projects.aiAssistedTag,
      aiAssistedSource: projects.aiAssistedSource,
    })
    .from(aiReports)
    .innerJoin(projects, eq(projects.id, aiReports.projectId))
    .where(eq(aiReports.id, input.reportId))
    .limit(1);
  if (!report) throw new MutationError(404, "Report not found.");
  if (report.maintainerUserId === actor.id) {
    throw new MutationError(403, "Maintainers cannot moderate reports against their own project.");
  }
  if (report.reporterId === actor.id) throw new MutationError(403, "You cannot moderate your own report.");
  if (report.status !== "pending") {
    throw new MutationError(409, `A ${report.status} report can't be marked ${input.status}.`);
  }

  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(aiReports)
      .set({
        status: input.status,
        resolvedBy: actor.id,
        resolvedAt: new Date(),
      })
      .where(and(eq(aiReports.id, input.reportId), eq(aiReports.status, "pending")))
      .returning();
    if (!row) throw new MutationError(409, "Another moderator updated this report first. Reload and try again.");

    if (input.status === "confirmed" && !report.aiAssistedTag) {
      await tx
        .update(projects)
        .set({ aiAssistedTag: true, aiAssistedSource: "staff_confirmed" })
        .where(and(eq(projects.id, report.projectId), eq(projects.aiAssistedTag, false)));
    }

    await audit(tx, actor, {
      action: `ai_report.${input.status}`,
      targetType: "ai_report",
      targetId: row.id,
      note: input.note,
      metadata: { projectId: row.projectId, from: report.status, to: input.status },
    });
    return row;
  });
}
