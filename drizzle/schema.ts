import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  char,
  check,
  date,
  index,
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
    isModerator: boolean("is_moderator").notNull().default(false),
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
  },
  (t) => [index("idx_games_title_trgm").using("gin", sql`${t.title} gin_trgm_ops`)],
);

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
    repoUrl: text("repo_url"),
    isOpenSource: boolean("is_open_source").notNull().default(false),
    hasCiBuilds: boolean("has_ci_builds").notNull().default(false),
    isAssetFree: boolean("is_asset_free").notNull().default(true),
    aiAssistedTag: boolean("ai_assisted_tag").notNull().default(false),
    lastCommitAt: timestamp("last_commit_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("idx_projects_game_type").on(t.gameId, t.type),
    index("idx_projects_parent").on(t.parentProjectId),
    index("idx_projects_name_trgm").using("gin", sql`${t.name} gin_trgm_ops`),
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
  },
  (t) => [
    unique("reviews_release_user_unique").on(t.releaseId, t.userId),
    index("idx_reviews_project_os").on(t.projectId, t.os),
    index("idx_reviews_created_at").on(t.createdAt),
    check("reviews_performance_range", sql`${t.performanceScore} BETWEEN 1.0 AND 5.0`),
    check("reviews_originality_range", sql`${t.originalityScore} BETWEEN 1.0 AND 5.0`),
    check("reviews_completeness_range", sql`${t.completenessScore} BETWEEN 1.0 AND 5.0`),
    check("reviews_setup_ease_range", sql`${t.setupEaseScore} BETWEEN 1.0 AND 5.0`),
    check("reviews_tags_max", sql`cardinality(${t.tags}) <= 3`),
  ],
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
