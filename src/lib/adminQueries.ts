import { and, desc, eq, exists, ilike, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { alias, type AnyPgColumn } from "drizzle-orm/pg-core";
import {
  aiReports,
  games,
  ipBans,
  moderationActions,
  moderationFlags,
  projectReleases,
  projects,
  reviews,
  securityReports,
  userBans,
  userIpEvents,
  users,
  type FlagTargetType,
} from "@db/schema";
import { db } from "@/lib/db";
import { activeIpBanWhere } from "@/lib/services/access";
import { activeBanWhere } from "@/lib/services/mutations";
import { cidrSchema } from "@/lib/validation/schemas";
import type { z } from "zod";
import type {
  adminAiReportsQuerySchema,
  adminAuditQuerySchema,
  adminFlagsQuerySchema,
  adminGamesQuerySchema,
  adminIpBansQuerySchema,
  adminReportsQuerySchema,
  adminReviewsQuerySchema,
  adminUsersQuerySchema,
} from "@/lib/validation/schemas";

export const ADMIN_PAGE_SIZE = 50;

const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const offset = (page: number) => (page - 1) * ADMIN_PAGE_SIZE;

/** Fetches one extra row to know whether a next page exists. */
function paged<T>(rows: T[]) {
  return { rows: rows.slice(0, ADMIN_PAGE_SIZE), hasMore: rows.length > ADMIN_PAGE_SIZE };
}

// Drizzle drops the table prefix from columns in single-table selects, so correlated
// subqueries there must name the outer column explicitly (e.g. sql`"users"."id"`).
const openFlagsOn = (type: FlagTargetType, id: SQL | AnyPgColumn) =>
  sql<number>`(SELECT COUNT(*)::int FROM ${moderationFlags} WHERE ${moderationFlags.targetType} = ${type} AND ${moderationFlags.targetId} = ${id} AND ${moderationFlags.status} = 'open')`;

const ipQuery = (q: string) => {
  const parsed = cidrSchema.safeParse(q);
  return parsed.success ? parsed.data : null;
};

// ============================================================================
// OVERVIEW
// ============================================================================
export async function getAdminOverview() {
  const [counts] = await db().execute<{
    open_flags: number;
    pending_reports: number;
    active_threats: number;
    active_user_bans: number;
    active_ip_bans: number;
    removed_reviews: number;
    actions_24h: number;
  }>(sql`
    SELECT
      (SELECT COUNT(*)::int FROM ${moderationFlags} WHERE ${moderationFlags.status} = 'open') AS open_flags,
      (SELECT COUNT(*)::int FROM ${securityReports} WHERE ${securityReports.status} = 'pending_verification') AS pending_reports,
      (SELECT COUNT(*)::int FROM ${securityReports} WHERE ${securityReports.status} = 'verified_threat') AS active_threats,
      (SELECT COUNT(DISTINCT ${userBans.userId})::int FROM ${userBans} WHERE ${activeBanWhere()}) AS active_user_bans,
      (SELECT COUNT(*)::int FROM ${ipBans} WHERE ${activeIpBanWhere()}) AS active_ip_bans,
      (SELECT COUNT(*)::int FROM ${reviews} WHERE ${reviews.removedAt} IS NOT NULL) AS removed_reviews,
      (SELECT COUNT(*)::int FROM ${moderationActions} WHERE ${moderationActions.createdAt} > NOW() - INTERVAL '24 hours') AS actions_24h
  `);
  const recent = await listAuditLog({ q: "", page: 1 }, 15);
  return { counts: counts!, recent: recent.rows };
}

// ============================================================================
// REVIEWS
// ============================================================================
export async function listAdminReviews(query: z.output<typeof adminReviewsQuerySchema>) {
  const author = alias(users, "author");
  const remover = alias(users, "remover");
  const where: SQL[] = [];
  if (query.status === "visible") where.push(isNull(reviews.removedAt));
  if (query.status === "removed") where.push(isNotNull(reviews.removedAt));
  if (query.user) where.push(eq(reviews.userId, query.user));
  if (query.flagged) where.push(sql`${openFlagsOn("review", reviews.id)} > 0`);
  if (query.q) {
    const p = like(query.q);
    where.push(or(ilike(reviews.body, p), ilike(author.username, p), ilike(projects.name, p), ilike(projects.slug, p))!);
  }

  const rows = await db()
    .select({
      id: reviews.id,
      body: reviews.body,
      hardwareNotes: reviews.hardwareNotes,
      os: reviews.os,
      tags: reviews.tags,
      performanceScore: reviews.performanceScore,
      originalityScore: reviews.originalityScore,
      completenessScore: reviews.completenessScore,
      setupEaseScore: reviews.setupEaseScore,
      createdAt: reviews.createdAt,
      removedAt: reviews.removedAt,
      removalReason: reviews.removalReason,
      removedByUsername: remover.username,
      authorId: author.id,
      authorUsername: author.username,
      authorTier: author.tier,
      projectSlug: projects.slug,
      projectName: projects.name,
      maintainerUserId: projects.maintainerUserId,
      versionTag: projectReleases.versionTag,
      openFlags: openFlagsOn("review", reviews.id),
    })
    .from(reviews)
    .innerJoin(author, eq(author.id, reviews.userId))
    .innerJoin(projects, eq(projects.id, reviews.projectId))
    .innerJoin(projectReleases, eq(projectReleases.id, reviews.releaseId))
    .leftJoin(remover, eq(remover.id, reviews.removedBy))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(reviews.createdAt))
    .limit(ADMIN_PAGE_SIZE + 1)
    .offset(offset(query.page));
  return paged(rows);
}
export type AdminReviewRow = Awaited<ReturnType<typeof listAdminReviews>>["rows"][number];

// ============================================================================
// SECURITY REPORTS
// ============================================================================
export async function listAdminReports(query: z.output<typeof adminReportsQuerySchema>) {
  const reporter = alias(users, "reporter");
  const moderator = alias(users, "moderator");
  const where: SQL[] = [];
  if (query.status === "open") where.push(inArray(securityReports.status, ["pending_verification", "verified_threat"]));
  else if (query.status !== "all") where.push(eq(securityReports.status, query.status));
  if (query.q) {
    const p = like(query.q);
    where.push(or(ilike(projects.name, p), ilike(projects.slug, p), ilike(reporter.username, p), ilike(securityReports.description, p))!);
  }

  const rows = await db()
    .select({
      id: securityReports.id,
      status: securityReports.status,
      behaviorCategory: securityReports.behaviorCategory,
      evidenceUrl: securityReports.evidenceUrl,
      description: securityReports.description,
      reviewerWeight: securityReports.reviewerWeight,
      moderatorNote: securityReports.moderatorNote,
      moderatedAt: securityReports.moderatedAt,
      moderatorUsername: moderator.username,
      createdAt: securityReports.createdAt,
      reporterId: securityReports.reporterId,
      reporterUsername: reporter.username,
      reporterTier: reporter.tier,
      projectSlug: projects.slug,
      projectName: projects.name,
      maintainerUserId: projects.maintainerUserId,
      versionTag: projectReleases.versionTag,
      releaseIsLatest: projectReleases.isLatest,
      openFlags: openFlagsOn("security_report", securityReports.id),
    })
    .from(securityReports)
    .innerJoin(projects, eq(projects.id, securityReports.projectId))
    .innerJoin(projectReleases, eq(projectReleases.id, securityReports.releaseId))
    .innerJoin(reporter, eq(reporter.id, securityReports.reporterId))
    .leftJoin(moderator, eq(moderator.id, securityReports.moderatedBy))
    .where(where.length ? and(...where) : undefined)
    .orderBy(query.status === "open" ? securityReports.createdAt : desc(securityReports.createdAt))
    .limit(ADMIN_PAGE_SIZE + 1)
    .offset(offset(query.page));
  return paged(rows);
}
export type AdminReportRow = Awaited<ReturnType<typeof listAdminReports>>["rows"][number];

// ============================================================================
// AI-ASSISTED REPORTS
// ============================================================================
export async function listAdminAiReports(query: z.output<typeof adminAiReportsQuerySchema>) {
  const reporter = alias(users, "reporter");
  const resolver = alias(users, "resolver");
  const where: SQL[] = [];
  if (query.status !== "all") where.push(eq(aiReports.status, query.status));
  if (query.q) {
    const p = like(query.q);
    where.push(or(ilike(projects.name, p), ilike(projects.slug, p), ilike(reporter.username, p), ilike(aiReports.note, p))!);
  }

  const rows = await db()
    .select({
      id: aiReports.id,
      status: aiReports.status,
      note: aiReports.note,
      createdAt: aiReports.createdAt,
      resolvedAt: aiReports.resolvedAt,
      reporterId: aiReports.reporterId,
      reporterUsername: reporter.username,
      reporterTier: reporter.tier,
      resolverUsername: resolver.username,
      projectSlug: projects.slug,
      projectName: projects.name,
      maintainerUserId: projects.maintainerUserId,
    })
    .from(aiReports)
    .innerJoin(projects, eq(projects.id, aiReports.projectId))
    .innerJoin(reporter, eq(reporter.id, aiReports.reporterId))
    .leftJoin(resolver, eq(resolver.id, aiReports.resolvedBy))
    .where(where.length ? and(...where) : undefined)
    .orderBy(query.status === "pending" ? aiReports.createdAt : desc(aiReports.createdAt))
    .limit(ADMIN_PAGE_SIZE + 1)
    .offset(offset(query.page));
  return paged(rows);
}
export type AdminAiReportRow = Awaited<ReturnType<typeof listAdminAiReports>>["rows"][number];

// ============================================================================
// FLAGS
// ============================================================================
export interface FlagTargetPreview {
  label: string;
  href: string | null;
  detail: string | null;
  /** Owner of the flagged item, for conflict checks in the UI. */
  ownerId: string | null;
  removed?: boolean;
}

async function flagPreviews(items: { targetType: FlagTargetType; targetId: string }[]) {
  const ids = (t: FlagTargetType) => [...new Set(items.filter((i) => i.targetType === t).map((i) => i.targetId))];
  const out = new Map<string, FlagTargetPreview>();
  const reviewIds = ids("review");
  const userIds = ids("user");
  const reportIds = ids("security_report");

  if (reviewIds.length) {
    const rows = await db()
      .select({
        id: reviews.id,
        body: reviews.body,
        removedAt: reviews.removedAt,
        userId: reviews.userId,
        username: users.username,
        projectName: projects.name,
      })
      .from(reviews)
      .innerJoin(users, eq(users.id, reviews.userId))
      .innerJoin(projects, eq(projects.id, reviews.projectId))
      .where(inArray(reviews.id, reviewIds));
    for (const r of rows) {
      out.set(r.id, {
        label: `Review by @${r.username} on ${r.projectName}`,
        href: `/admin/reviews?q=${encodeURIComponent(r.username)}&status=all`,
        detail: r.body?.slice(0, 280) ?? null,
        ownerId: r.userId,
        removed: !!r.removedAt,
      });
    }
  }
  if (userIds.length) {
    const rows = await db()
      .select({ id: users.id, username: users.username, role: users.role })
      .from(users)
      .where(inArray(users.id, userIds));
    for (const u of rows) {
      out.set(u.id, { label: `@${u.username}`, href: `/admin/users/${u.id}`, detail: u.role, ownerId: u.id });
    }
  }
  if (reportIds.length) {
    const rows = await db()
      .select({
        id: securityReports.id,
        behavior: securityReports.behaviorCategory,
        description: securityReports.description,
        reporterId: securityReports.reporterId,
        projectName: projects.name,
      })
      .from(securityReports)
      .innerJoin(projects, eq(projects.id, securityReports.projectId))
      .where(inArray(securityReports.id, reportIds));
    for (const r of rows) {
      out.set(r.id, {
        label: `Security report on ${r.projectName} (${r.behavior.replace(/_/g, " ")})`,
        href: `/admin/reports?q=${encodeURIComponent(r.projectName)}&status=all`,
        detail: r.description.slice(0, 280),
        ownerId: r.reporterId,
      });
    }
  }
  return out;
}

export async function listAdminFlags(query: z.output<typeof adminFlagsQuerySchema>) {
  const creator = alias(users, "creator");
  const resolver = alias(users, "resolver");
  const where: SQL[] = [];
  if (query.status !== "all") where.push(eq(moderationFlags.status, query.status));
  if (query.type !== "all") where.push(eq(moderationFlags.targetType, query.type));

  const rows = await db()
    .select({
      id: moderationFlags.id,
      targetType: moderationFlags.targetType,
      targetId: moderationFlags.targetId,
      note: moderationFlags.note,
      status: moderationFlags.status,
      createdAt: moderationFlags.createdAt,
      createdByUsername: creator.username,
      resolvedAt: moderationFlags.resolvedAt,
      resolvedByUsername: resolver.username,
      resolutionNote: moderationFlags.resolutionNote,
    })
    .from(moderationFlags)
    .leftJoin(creator, eq(creator.id, moderationFlags.createdBy))
    .leftJoin(resolver, eq(resolver.id, moderationFlags.resolvedBy))
    .where(where.length ? and(...where) : undefined)
    .orderBy(query.status === "open" ? moderationFlags.createdAt : desc(moderationFlags.createdAt))
    .limit(ADMIN_PAGE_SIZE + 1)
    .offset(offset(query.page));
  const page = paged(rows);
  const previews = await flagPreviews(page.rows);
  return {
    ...page,
    rows: page.rows.map((f) => ({ ...f, target: previews.get(f.targetId) ?? null })),
  };
}
export type AdminFlagRow = Awaited<ReturnType<typeof listAdminFlags>>["rows"][number];

// ============================================================================
// USERS
// ============================================================================
const activeBanExpiry = sql<Date | null | "none">`(
  SELECT CASE WHEN COUNT(*) = 0 THEN 'none' WHEN bool_or(${userBans.expiresAt} IS NULL) THEN NULL ELSE MAX(${userBans.expiresAt})::text END
  FROM ${userBans} WHERE ${userBans.userId} = ${users.id} AND ${activeBanWhere()}
)`;

export async function listAdminUsers(query: z.output<typeof adminUsersQuerySchema>, opts: { canSearchIp: boolean }) {
  const where: SQL[] = [];
  if (query.role === "staff") where.push(inArray(users.role, ["moderator", "admin"]));
  else if (query.role !== "all") where.push(eq(users.role, query.role));
  if (query.banned) {
    where.push(
      exists(
        db()
          .select({ one: sql`1` })
          .from(userBans)
          .where(and(eq(userBans.userId, users.id), activeBanWhere())),
      ),
    );
  }
  if (query.q) {
    const cidr = opts.canSearchIp ? ipQuery(query.q) : null;
    if (cidr) {
      where.push(
        exists(
          db()
            .select({ one: sql`1` })
            .from(userIpEvents)
            .where(and(eq(userIpEvents.userId, users.id), sql`${userIpEvents.ip} <<= network(${cidr}::inet)`)),
        ),
      );
    } else {
      const p = like(query.q);
      where.push(or(ilike(users.username, p), ilike(users.email, p), ilike(users.name, p))!);
    }
  }

  const rows = await db()
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      role: users.role,
      tier: users.tier,
      createdAt: users.createdAt,
      reviewCount: sql<number>`(SELECT COUNT(*)::int FROM ${reviews} WHERE ${reviews.userId} = "users"."id")`,
      openFlags: openFlagsOn("user", sql`"users"."id"`),
      banState: activeBanExpiry,
    })
    .from(users)
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(users.createdAt))
    .limit(ADMIN_PAGE_SIZE + 1)
    .offset(offset(query.page));
  return paged(rows.map(({ banState, ...u }) => ({ ...u, ban: banStateToBan(banState) })));
}
export type AdminUserRow = Awaited<ReturnType<typeof listAdminUsers>>["rows"][number];

function banStateToBan(state: unknown): { active: boolean; expiresAt: Date | null } {
  if (state === "none") return { active: false, expiresAt: null };
  if (state === null || state === undefined) return { active: true, expiresAt: null };
  return { active: true, expiresAt: new Date(state as string) };
}

export async function getAdminUser(userId: string, opts: { includeIps: boolean }) {
  const [user] = await db().select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) return null;

  const creator = alias(users, "creator");
  const revoker = alias(users, "revoker");
  const actor = alias(users, "actor");

  const [bans, reviewRows, reports, flags, audit, ips] = await Promise.all([
    db()
      .select({
        id: userBans.id,
        reason: userBans.reason,
        createdAt: userBans.createdAt,
        expiresAt: userBans.expiresAt,
        revokedAt: userBans.revokedAt,
        createdByUsername: creator.username,
        revokedByUsername: revoker.username,
        active: sql<boolean>`${activeBanWhere()}`,
      })
      .from(userBans)
      .leftJoin(creator, eq(creator.id, userBans.createdBy))
      .leftJoin(revoker, eq(revoker.id, userBans.revokedBy))
      .where(eq(userBans.userId, userId))
      .orderBy(desc(userBans.createdAt)),
    listAdminReviews({ q: "", status: "all", flagged: "", user: userId, page: 1 }),
    db()
      .select({
        id: securityReports.id,
        status: securityReports.status,
        behaviorCategory: securityReports.behaviorCategory,
        createdAt: securityReports.createdAt,
        projectName: projects.name,
        projectSlug: projects.slug,
      })
      .from(securityReports)
      .innerJoin(projects, eq(projects.id, securityReports.projectId))
      .where(eq(securityReports.reporterId, userId))
      .orderBy(desc(securityReports.createdAt))
      .limit(50),
    db()
      .select({
        id: moderationFlags.id,
        note: moderationFlags.note,
        status: moderationFlags.status,
        createdAt: moderationFlags.createdAt,
        createdByUsername: creator.username,
        resolutionNote: moderationFlags.resolutionNote,
      })
      .from(moderationFlags)
      .leftJoin(creator, eq(creator.id, moderationFlags.createdBy))
      .where(and(eq(moderationFlags.targetType, "user"), eq(moderationFlags.targetId, userId)))
      .orderBy(desc(moderationFlags.createdAt))
      .limit(50),
    db()
      .select({
        id: moderationActions.id,
        action: moderationActions.action,
        targetType: moderationActions.targetType,
        targetId: moderationActions.targetId,
        note: moderationActions.note,
        metadata: moderationActions.metadata,
        createdAt: moderationActions.createdAt,
        actorUsername: actor.username,
        actorId: moderationActions.actorId,
      })
      .from(moderationActions)
      .leftJoin(actor, eq(actor.id, moderationActions.actorId))
      .where(or(eq(moderationActions.targetId, userId), eq(moderationActions.actorId, userId)))
      .orderBy(desc(moderationActions.createdAt))
      .limit(50),
    opts.includeIps
      ? db().execute<{ ip: string; last_seen: Date; events: number; other_accounts: number }>(sql`
          SELECT e.ip::text AS ip, MAX(e.created_at) AS last_seen, COUNT(*)::int AS events,
            (SELECT COUNT(DISTINCT o.user_id)::int FROM ${userIpEvents} o WHERE o.ip = e.ip AND o.user_id <> ${userId}) AS other_accounts
          FROM ${userIpEvents} e
          WHERE e.user_id = ${userId}
          GROUP BY e.ip
          ORDER BY last_seen DESC
          LIMIT 25
        `)
      : Promise.resolve([]),
  ]);

  return {
    user,
    bans,
    activeBan: bans.find((b) => b.active) ?? null,
    reviews: reviewRows.rows,
    reports,
    flags,
    audit,
    ips: ips.map((r) => ({ ip: r.ip, lastSeen: new Date(r.last_seen), events: r.events, otherAccounts: r.other_accounts })),
  };
}
export type AdminUserDetail = NonNullable<Awaited<ReturnType<typeof getAdminUser>>>;

// ============================================================================
// AUDIT LOG & IP BANS
// ============================================================================
export async function listAuditLog(query: z.output<typeof adminAuditQuerySchema>, limit = ADMIN_PAGE_SIZE) {
  const actor = alias(users, "actor");
  const where: SQL[] = [];
  if (query.target) where.push(or(eq(moderationActions.targetId, query.target), eq(moderationActions.actorId, query.target))!);
  if (query.q) {
    const p = like(query.q);
    where.push(or(ilike(moderationActions.action, p), ilike(actor.username, p), ilike(moderationActions.note, p))!);
  }
  const rows = await db()
    .select({
      id: moderationActions.id,
      action: moderationActions.action,
      targetType: moderationActions.targetType,
      targetId: moderationActions.targetId,
      note: moderationActions.note,
      metadata: moderationActions.metadata,
      createdAt: moderationActions.createdAt,
      actorId: moderationActions.actorId,
      actorUsername: actor.username,
    })
    .from(moderationActions)
    .leftJoin(actor, eq(actor.id, moderationActions.actorId))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(moderationActions.createdAt))
    .limit(limit + 1)
    .offset((query.page - 1) * limit);
  return { rows: rows.slice(0, limit), hasMore: rows.length > limit };
}
export type AuditRow = Awaited<ReturnType<typeof listAuditLog>>["rows"][number];

export async function listIpBans(query: z.output<typeof adminIpBansQuerySchema>) {
  const creator = alias(users, "creator");
  const rows = await db()
    .select({
      id: ipBans.id,
      cidr: ipBans.cidr,
      reason: ipBans.reason,
      createdAt: ipBans.createdAt,
      expiresAt: ipBans.expiresAt,
      revokedAt: ipBans.revokedAt,
      createdByUsername: creator.username,
      active: sql<boolean>`${activeIpBanWhere()}`,
      knownUsers: sql<number>`(SELECT COUNT(DISTINCT ${userIpEvents.userId})::int FROM ${userIpEvents} WHERE ${userIpEvents.ip} <<= ${ipBans.cidr})`,
    })
    .from(ipBans)
    .leftJoin(creator, eq(creator.id, ipBans.createdBy))
    .where(query.status === "active" ? activeIpBanWhere() : undefined)
    .orderBy(desc(ipBans.createdAt))
    .limit(ADMIN_PAGE_SIZE + 1)
    .offset(offset(query.page));
  return paged(rows);
}
export type IpBanRow = Awaited<ReturnType<typeof listIpBans>>["rows"][number];

// ============================================================================
// GAMES
// ============================================================================
export async function listAdminGames(query: z.output<typeof adminGamesQuerySchema>) {
  const where: SQL[] = [];
  if (query.q) {
    const p = like(query.q);
    where.push(
      or(ilike(games.title, p), ilike(games.slug, p), eq(games.wikidataId, query.q.toUpperCase()), ilike(games.originalPlatform, p))!,
    );
  }
  if (query.linked === "unlinked") where.push(and(isNull(games.wikidataId), isNull(games.igdbId))!);
  const rows = await db()
    .select({
      id: games.id,
      slug: games.slug,
      title: games.title,
      originalPlatform: games.originalPlatform,
      releaseYear: games.releaseYear,
      wikidataId: games.wikidataId,
      igdbId: games.igdbId,
      projectCount: sql<number>`(SELECT COUNT(*)::int FROM ${projects} WHERE ${projects.gameId} = "games"."id")`,
    })
    .from(games)
    .where(where.length ? and(...where) : undefined)
    .orderBy(games.title, games.releaseYear)
    .limit(ADMIN_PAGE_SIZE + 1)
    .offset(offset(query.page));
  return paged(rows);
}
export type AdminGameRow = Awaited<ReturnType<typeof listAdminGames>>["rows"][number];

// ============================================================================
// COMMAND PALETTE
// ============================================================================
export async function paletteSearch(q: string) {
  const p = like(q);
  const [userRows, projectRows] = await Promise.all([
    db()
      .select({ id: users.id, username: users.username, role: users.role })
      .from(users)
      .where(or(ilike(users.username, p), ilike(users.email, p)))
      .orderBy(users.username)
      .limit(6),
    db()
      .select({ id: projects.id, name: projects.name, slug: projects.slug })
      .from(projects)
      .where(or(ilike(projects.name, p), ilike(projects.slug, p)))
      .orderBy(projects.name)
      .limit(6),
  ]);
  return { users: userRows, projects: projectRows };
}

