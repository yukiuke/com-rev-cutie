import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  char,
  check,
  cidr,
  date,
  index,
  inet,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

// ============================================================================
// 1. USERS & TIERED OAUTH VERIFICATION
// ============================================================================
export const verificationTier = pgEnum("verification_tier", [
  "tier_0_unverified",
  "tier_1_community",
  "tier_2_developer",
  "tier_3_maintainer",
]);

export type VerificationTier = (typeof verificationTier.enumValues)[number];

export const userRole = pgEnum("user_role", ["user", "moderator", "admin"]);
export type UserRole = (typeof userRole.enumValues)[number];

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    username: varchar("username", { length: 32 })
      .notNull()
      .unique()
      .$defaultFn(() => `user_${randomBytes(5).toString("hex")}`),
    email: varchar("email", { length: 255 }).unique(),
    tier: verificationTier("tier").notNull().default("tier_0_unverified"),
    oauthProvider: varchar("oauth_provider", { length: 20 }),
    oauthProviderId: varchar("oauth_provider_id", { length: 128 }),
    oauthAccountCreatedAt: timestamp("oauth_account_created_at", { withTimezone: true }),
    publicRepoCount: integer("public_repo_count").notNull().default(0),
    reputationScore: numeric("reputation_score", { precision: 6, scale: 2, mode: "number" })
      .notNull()
      .default(0),
    role: userRole("role").notNull().default("user"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Auth.js adapter columns
    name: text("name"),
    image: text("image"),
    emailVerified: timestamp("email_verified", { mode: "date", withTimezone: true }),
  },
  (t) => [unique("users_oauth_provider_unique").on(t.oauthProvider, t.oauthProviderId)],
);

// Auth.js adapter tables
export const accounts = pgTable(
  "accounts",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").$type<"oauth" | "oidc" | "email" | "webauthn">().notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
    // Provider handle (GitHub/GitLab login, Steam custom URL...), refreshed on every sign-in.
    // Repo ownership is verified against this, never against users.username.
    login: text("login"),
  },
  (t) => [
    primaryKey({ columns: [t.provider, t.providerAccountId] }),
    index("idx_accounts_provider_login").on(t.provider, sql`lower(${t.login})`),
  ],
);

export const sessions = pgTable("sessions", {
  sessionToken: text("session_token").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { mode: "date", withTimezone: true }).notNull(),
});

export const verificationTokens = pgTable(
  "verification_tokens",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { mode: "date", withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.identifier, t.token] })],
);

// ============================================================================
// 2. GAMES & PROJECTS (WITH FORK LINEAGE TREE)
// ============================================================================
export const projectType = pgEnum("project_type", ["decomp", "recomp", "port", "mod", "plugin"]);
export type ProjectType = (typeof projectType.enumValues)[number];

export const games = pgTable(
  "games",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: varchar("slug", { length: 120 }).notNull().unique(),
    title: varchar("title", { length: 200 }).notNull(),
    originalPlatform: varchar("original_platform", { length: 40 }).notNull(),
    releaseYear: smallint("release_year"),
    /** Wikidata item (e.g. Q1059542); preferred catalog identity. */
    wikidataId: varchar("wikidata_id", { length: 16 }).unique(),
    /** IGDB numeric game id; fallback catalog identity. */
    igdbId: integer("igdb_id").unique(),
  },
  (t) => [index("idx_games_title_trgm").using("gin", sql`${t.title} gin_trgm_ops`)],
);

export const aiAssistedSource = pgEnum("ai_assisted_source", ["disclosed", "staff_confirmed"]);
export type AiAssistedSource = (typeof aiAssistedSource.enumValues)[number];

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    gameId: uuid("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    parentProjectId: uuid("parent_project_id").references((): AnyPgColumn => projects.id, {
      onDelete: "set null",
    }),
    maintainerUserId: uuid("maintainer_user_id").references(() => users.id, { onDelete: "set null" }),
    slug: varchar("slug", { length: 140 }).notNull().unique(),
    name: varchar("name", { length: 200 }).notNull(),
    summary: varchar("summary", { length: 280 }).notNull(),
    type: projectType("type").notNull(),
    /** Region / revision / ROM set the project targets, e.g. "Rev A (990608)". */
    gameVersion: varchar("game_version", { length: 80 }),
    repoUrl: text("repo_url"),
    isOpenSource: boolean("is_open_source").notNull().default(false),
    hasCiBuilds: boolean("has_ci_builds").notNull().default(false),
    isAssetFree: boolean("is_asset_free").notNull().default(true),
    aiAssistedTag: boolean("ai_assisted_tag").notNull().default(false),
    aiAssistedSource: aiAssistedSource("ai_assisted_source"),
    lastCommitAt: timestamp("last_commit_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_projects_game_type").on(t.gameId, t.type),
    index("idx_projects_parent").on(t.parentProjectId),
    index("idx_projects_name_trgm").using("gin", sql`${t.name} gin_trgm_ops`),
    uniqueIndex("uniq_projects_repo_url")
      .on(sql`lower(${t.repoUrl})`)
      .where(sql`${t.repoUrl} IS NOT NULL`),
    check(
      "projects_ai_assisted_source_check",
      sql`(${t.aiAssistedTag} = false AND ${t.aiAssistedSource} IS NULL) OR (${t.aiAssistedTag} = true AND ${t.aiAssistedSource} IS NOT NULL)`,
    ),
  ],
);

// ============================================================================
// 3. VERSION-PINNED RELEASES & TELEMETRY
// ============================================================================
export const projectReleases = pgTable(
  "project_releases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    versionTag: varchar("version_tag", { length: 64 }).notNull(),
    isLatest: boolean("is_latest").notNull().default(false),
    sha256Hash: char("sha256_hash", { length: 64 }),
    vtMaliciousCount: smallint("vt_malicious_count"),
    vtTotalEngines: smallint("vt_total_engines"),
    releasedAt: timestamp("released_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("project_releases_project_version_unique").on(t.projectId, t.versionTag),
    index("idx_releases_latest").on(t.projectId).where(sql`${t.isLatest} = TRUE`),
  ],
);

// ============================================================================
// 4. VERSION-PINNED & HARDWARE-CONTEXTUALIZED REVIEWS
// ============================================================================
export const targetOs = pgEnum("target_os", ["windows", "linux_steamos", "macos", "android", "other"]);
export const cpuArch = pgEnum("cpu_arch", ["x86_64", "arm64", "other"]);
export type TargetOs = (typeof targetOs.enumValues)[number];
export type CpuArch = (typeof cpuArch.enumValues)[number];

const score = (name: string) => numeric(name, { precision: 2, scale: 1, mode: "number" }).notNull();

export const reviews = pgTable(
  "reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    releaseId: uuid("release_id")
      .notNull()
      .references(() => projectReleases.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    os: targetOs("os").notNull(),
    arch: cpuArch("arch").notNull().default("x86_64"),
    hardwareNotes: varchar("hardware_notes", { length: 160 }),
    performanceScore: score("performance_score"),
    originalityScore: score("originality_score"),
    completenessScore: score("completeness_score"),
    setupEaseScore: score("setup_ease_score"),
    tags: text("tags").array().notNull().default(sql`'{}'`),
    body: text("body"),
    baseWeight: numeric("base_weight", { precision: 4, scale: 3, mode: "number" }).notNull(),
    helpfulUpvotes: integer("helpful_upvotes").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Soft delete: removed reviews are hidden from the site and excluded from scoring.
    removedAt: timestamp("removed_at", { withTimezone: true }),
    removedBy: uuid("removed_by").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
    removalReason: varchar("removal_reason", { length: 500 }),
    // Author withdrawal: hidden from the site and scoring; the unique (release, user) slot stays occupied.
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
  },
  (t) => [
    unique("reviews_release_user_unique").on(t.releaseId, t.userId),
    index("idx_reviews_project_os").on(t.projectId, t.os),
    index("idx_reviews_created_at").on(t.createdAt),
    index("idx_reviews_visible_project").on(t.projectId).where(sql`${t.removedAt} IS NULL`),
    index("idx_reviews_user").on(t.userId),
    check("reviews_performance_range", sql`${t.performanceScore} BETWEEN 1.0 AND 5.0`),
    check("reviews_originality_range", sql`${t.originalityScore} BETWEEN 1.0 AND 5.0`),
    check("reviews_completeness_range", sql`${t.completenessScore} BETWEEN 1.0 AND 5.0`),
    check("reviews_setup_ease_range", sql`${t.setupEaseScore} BETWEEN 1.0 AND 5.0`),
    check("reviews_tags_max", sql`cardinality(${t.tags}) <= 3`),
  ],
);

/** One helpful vote per user per review. `reviews.helpful_upvotes` is the row count. */
export const reviewHelpfulVotes = pgTable(
  "review_helpful_votes",
  {
    reviewId: uuid("review_id")
      .notNull()
      .references(() => reviews.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "review_helpful_votes_review_id_user_id_pk", columns: [t.reviewId, t.userId] })],
);

// ============================================================================
// 5. EVIDENCE-GATED SECURITY REPORTS
// ============================================================================
export const securityFlagStatus = pgEnum("security_flag_status", [
  "pending_verification",
  "verified_threat",
  "resolved_in_newer_release",
  "false_positive",
]);
export type SecurityFlagStatus = (typeof securityFlagStatus.enumValues)[number];

export const securityReports = pgTable(
  "security_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    releaseId: uuid("release_id")
      .notNull()
      .references(() => projectReleases.id, { onDelete: "cascade" }),
    reporterId: uuid("reporter_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    behaviorCategory: varchar("behavior_category", { length: 50 }).notNull(),
    evidenceUrl: text("evidence_url").notNull(),
    description: text("description").notNull(),
    status: securityFlagStatus("status").notNull().default("pending_verification"),
    reviewerWeight: numeric("reviewer_weight", { precision: 4, scale: 3, mode: "number" }).notNull(),
    moderatedBy: uuid("moderated_by").references(() => users.id, { onDelete: "set null" }),
    moderatedAt: timestamp("moderated_at", { withTimezone: true }),
    moderatorNote: varchar("moderator_note", { length: 500 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_security_reports_release").on(t.releaseId, t.status),
    index("idx_security_reports_status").on(t.status, t.createdAt),
  ],
);

// ============================================================================
// 5b. COMMUNITY AI-ASSISTED REPORTS
// ============================================================================
export const aiReportStatus = pgEnum("ai_report_status", ["pending", "confirmed", "rejected"]);
export type AiReportStatus = (typeof aiReportStatus.enumValues)[number];

export const aiReports = pgTable(
  "ai_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    reporterId: uuid("reporter_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    note: varchar("note", { length: 500 }).notNull(),
    status: aiReportStatus("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: uuid("resolved_by").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [
    uniqueIndex("uniq_ai_reports_pending_project_reporter")
      .on(t.projectId, t.reporterId)
      .where(sql`${t.status} = 'pending'`),
    index("idx_ai_reports_status").on(t.status, t.createdAt),
  ],
);

// ============================================================================
// 6. MATERIALIZED AGGREGATE SCORES
// ============================================================================
export type OsBreakdown = Partial<Record<TargetOs, { avg: number; count: number }>>;

const metric = (name: string) =>
  numeric(name, { precision: 3, scale: 2, mode: "number" }).notNull().default(3.2);

export const projectScoreSummaries = pgTable(
  "project_score_summaries",
  {
    projectId: uuid("project_id")
      .primaryKey()
      .references(() => projects.id, { onDelete: "cascade" }),
    totalReviews: integer("total_reviews").notNull().default(0),
    weightedPerformance: metric("weighted_performance"),
    weightedOriginality: metric("weighted_originality"),
    weightedCompleteness: metric("weighted_completeness"),
    weightedSetupEase: metric("weighted_setup_ease"),
    securityTrustIndex: numeric("security_trust_index", { precision: 5, scale: 2, mode: "number" })
      .notNull()
      .default(50),
    compositeSignalScore: numeric("composite_signal_score", { precision: 5, scale: 2, mode: "number" })
      .notNull()
      .default(0),
    sentimentBadge: varchar("sentiment_badge", { length: 40 }).notNull().default("Unrated"),
    topTags: text("top_tags").array().notNull().default(sql`'{}'`),
    osBreakdown: jsonb("os_breakdown").$type<OsBreakdown>().notNull().default({}),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("idx_summaries_signal_sort").on(sql`${t.compositeSignalScore} DESC`)],
);

/** One snapshot per project per UTC day; the last recalculation of the day wins. */
export const projectScoreHistory = pgTable(
  "project_score_history",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    compositeSignalScore: numeric("composite_signal_score", { precision: 5, scale: 2, mode: "number" }).notNull(),
    securityTrustIndex: numeric("security_trust_index", { precision: 5, scale: 2, mode: "number" }).notNull(),
    totalReviews: integer("total_reviews").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.day] })],
);

// ============================================================================
// 7. MODERATION: FLAGS, BANS, IP TRAIL, AUDIT LOG, SITE SETTINGS
// ============================================================================
export const flagTargetType = pgEnum("flag_target_type", ["review", "user", "security_report"]);
export type FlagTargetType = (typeof flagTargetType.enumValues)[number];
export const flagStatus = pgEnum("flag_status", ["open", "resolved", "dismissed"]);
export type FlagStatus = (typeof flagStatus.enumValues)[number];

export const moderationFlags = pgTable(
  "moderation_flags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    targetType: flagTargetType("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    note: varchar("note", { length: 1000 }),
    status: flagStatus("status").notNull().default("open"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedBy: uuid("resolved_by").references(() => users.id, { onDelete: "set null" }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolutionNote: varchar("resolution_note", { length: 1000 }),
  },
  (t) => [
    index("idx_flags_status").on(t.status, t.createdAt),
    index("idx_flags_target").on(t.targetType, t.targetId),
  ],
);

export const userBans = pgTable(
  "user_bans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    reason: varchar("reason", { length: 500 }).notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Null means permanent. */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedBy: uuid("revoked_by").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [index("idx_user_bans_user").on(t.userId, t.createdAt)],
);

export const ipBans = pgTable(
  "ip_bans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cidr: cidr("cidr").notNull(),
    reason: varchar("reason", { length: 500 }).notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedBy: uuid("revoked_by").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [index("idx_ip_bans_cidr").using("gist", t.cidr.op("inet_ops"))],
);

export const ipEvent = pgEnum("ip_event", ["sign_in", "review", "security_report", "project", "release"]);
export type IpEvent = (typeof ipEvent.enumValues)[number];

/** Raw client IPs, purged after IP_RETENTION_DAYS by the worker. */
export const userIpEvents = pgTable(
  "user_ip_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    ip: inet("ip").notNull(),
    event: ipEvent("event").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_ip_events_user").on(t.userId, t.createdAt),
    index("idx_ip_events_ip").using("gist", t.ip.op("inet_ops")),
    index("idx_ip_events_created_at").on(t.createdAt),
  ],
);

/** Append-only audit log of every staff action. */
export const moderationActions = pgTable(
  "moderation_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    action: varchar("action", { length: 48 }).notNull(),
    targetType: varchar("target_type", { length: 32 }).notNull(),
    targetId: uuid("target_id"),
    note: varchar("note", { length: 1000 }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    ip: inet("ip"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_mod_actions_created_at").on(t.createdAt),
    index("idx_mod_actions_target").on(t.targetType, t.targetId),
    index("idx_mod_actions_actor").on(t.actorId, t.createdAt),
  ],
);

export const siteSettings = pgTable("site_settings", {
  key: varchar("key", { length: 64 }).primaryKey(),
  value: jsonb("value").notNull(),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
