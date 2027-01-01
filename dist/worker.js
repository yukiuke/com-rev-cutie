var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/worker/index.ts
import { Worker } from "bullmq";
import { isNotNull as isNotNull3 } from "drizzle-orm";

// drizzle/schema.ts
var schema_exports = {};
__export(schema_exports, {
  accounts: () => accounts,
  cpuArch: () => cpuArch,
  flagStatus: () => flagStatus,
  flagTargetType: () => flagTargetType,
  games: () => games,
  ipBans: () => ipBans,
  ipEvent: () => ipEvent,
  moderationActions: () => moderationActions,
  moderationFlags: () => moderationFlags,
  projectReleases: () => projectReleases,
  projectScoreHistory: () => projectScoreHistory,
  projectScoreSummaries: () => projectScoreSummaries,
  projectType: () => projectType,
  projects: () => projects,
  reviews: () => reviews,
  securityFlagStatus: () => securityFlagStatus,
  securityReports: () => securityReports,
  sessions: () => sessions,
  siteSettings: () => siteSettings,
  targetOs: () => targetOs,
  userBans: () => userBans,
  userIpEvents: () => userIpEvents,
  userRole: () => userRole,
  users: () => users,
  verificationTier: () => verificationTier,
  verificationTokens: () => verificationTokens
});
import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import {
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
  varchar
} from "drizzle-orm/pg-core";
var verificationTier = pgEnum("verification_tier", [
  "tier_0_unverified",
  "tier_1_community",
  "tier_2_developer",
  "tier_3_maintainer"
]);
var userRole = pgEnum("user_role", ["user", "moderator", "admin"]);
var users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    username: varchar("username", { length: 32 }).notNull().unique().$defaultFn(() => `user_${randomBytes(5).toString("hex")}`),
    email: varchar("email", { length: 255 }).unique(),
    tier: verificationTier("tier").notNull().default("tier_0_unverified"),
    oauthProvider: varchar("oauth_provider", { length: 20 }),
    oauthProviderId: varchar("oauth_provider_id", { length: 128 }),
    oauthAccountCreatedAt: timestamp("oauth_account_created_at", { withTimezone: true }),
    publicRepoCount: integer("public_repo_count").notNull().default(0),
    reputationScore: numeric("reputation_score", { precision: 6, scale: 2, mode: "number" }).notNull().default(0),
    role: userRole("role").notNull().default("user"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Auth.js adapter columns
    name: text("name"),
    image: text("image"),
    emailVerified: timestamp("email_verified", { mode: "date", withTimezone: true })
  },
  (t) => [unique("users_oauth_provider_unique").on(t.oauthProvider, t.oauthProviderId)]
);
var accounts = pgTable(
  "accounts",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    type: text("type").$type().notNull(),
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
    login: text("login")
  },
  (t) => [
    primaryKey({ columns: [t.provider, t.providerAccountId] }),
    index("idx_accounts_provider_login").on(t.provider, sql`lower(${t.login})`)
  ]
);
var sessions = pgTable("sessions", {
  sessionToken: text("session_token").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { mode: "date", withTimezone: true }).notNull()
});
var verificationTokens = pgTable(
  "verification_tokens",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { mode: "date", withTimezone: true }).notNull()
  },
  (t) => [primaryKey({ columns: [t.identifier, t.token] })]
);
var projectType = pgEnum("project_type", ["decomp", "recomp", "port", "mod", "plugin"]);
var games = pgTable(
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
    igdbId: integer("igdb_id").unique()
  },
  (t) => [index("idx_games_title_trgm").using("gin", sql`${t.title} gin_trgm_ops`)]
);
var projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    gameId: uuid("game_id").notNull().references(() => games.id, { onDelete: "cascade" }),
    parentProjectId: uuid("parent_project_id").references(() => projects.id, {
      onDelete: "set null"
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
    lastCommitAt: timestamp("last_commit_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    index("idx_projects_game_type").on(t.gameId, t.type),
    index("idx_projects_parent").on(t.parentProjectId),
    index("idx_projects_name_trgm").using("gin", sql`${t.name} gin_trgm_ops`),
    uniqueIndex("uniq_projects_repo_url").on(sql`lower(${t.repoUrl})`).where(sql`${t.repoUrl} IS NOT NULL`)
  ]
);
var projectReleases = pgTable(
  "project_releases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    versionTag: varchar("version_tag", { length: 64 }).notNull(),
    isLatest: boolean("is_latest").notNull().default(false),
    sha256Hash: char("sha256_hash", { length: 64 }),
    vtMaliciousCount: smallint("vt_malicious_count"),
    vtTotalEngines: smallint("vt_total_engines"),
    releasedAt: timestamp("released_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    unique("project_releases_project_version_unique").on(t.projectId, t.versionTag),
    index("idx_releases_latest").on(t.projectId).where(sql`${t.isLatest} = TRUE`)
  ]
);
var targetOs = pgEnum("target_os", ["windows", "linux_steamos", "macos", "android", "other"]);
var cpuArch = pgEnum("cpu_arch", ["x86_64", "arm64", "other"]);
var score = (name) => numeric(name, { precision: 2, scale: 1, mode: "number" }).notNull();
var reviews = pgTable(
  "reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    releaseId: uuid("release_id").notNull().references(() => projectReleases.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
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
    removedBy: uuid("removed_by").references(() => users.id, { onDelete: "set null" }),
    removalReason: varchar("removal_reason", { length: 500 })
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
    check("reviews_tags_max", sql`cardinality(${t.tags}) <= 3`)
  ]
);
var securityFlagStatus = pgEnum("security_flag_status", [
  "pending_verification",
  "verified_threat",
  "resolved_in_newer_release",
  "false_positive"
]);
var securityReports = pgTable(
  "security_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    releaseId: uuid("release_id").notNull().references(() => projectReleases.id, { onDelete: "cascade" }),
    reporterId: uuid("reporter_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    behaviorCategory: varchar("behavior_category", { length: 50 }).notNull(),
    evidenceUrl: text("evidence_url").notNull(),
    description: text("description").notNull(),
    status: securityFlagStatus("status").notNull().default("pending_verification"),
    reviewerWeight: numeric("reviewer_weight", { precision: 4, scale: 3, mode: "number" }).notNull(),
    moderatedBy: uuid("moderated_by").references(() => users.id, { onDelete: "set null" }),
    moderatedAt: timestamp("moderated_at", { withTimezone: true }),
    moderatorNote: varchar("moderator_note", { length: 500 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    index("idx_security_reports_release").on(t.releaseId, t.status),
    index("idx_security_reports_status").on(t.status, t.createdAt)
  ]
);
var metric = (name) => numeric(name, { precision: 3, scale: 2, mode: "number" }).notNull().default(3.2);
var projectScoreSummaries = pgTable(
  "project_score_summaries",
  {
    projectId: uuid("project_id").primaryKey().references(() => projects.id, { onDelete: "cascade" }),
    totalReviews: integer("total_reviews").notNull().default(0),
    weightedPerformance: metric("weighted_performance"),
    weightedOriginality: metric("weighted_originality"),
    weightedCompleteness: metric("weighted_completeness"),
    weightedSetupEase: metric("weighted_setup_ease"),
    securityTrustIndex: numeric("security_trust_index", { precision: 5, scale: 2, mode: "number" }).notNull().default(50),
    compositeSignalScore: numeric("composite_signal_score", { precision: 5, scale: 2, mode: "number" }).notNull().default(0),
    sentimentBadge: varchar("sentiment_badge", { length: 40 }).notNull().default("Unrated"),
    topTags: text("top_tags").array().notNull().default(sql`'{}'`),
    osBreakdown: jsonb("os_breakdown").$type().notNull().default({}),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("idx_summaries_signal_sort").on(sql`${t.compositeSignalScore} DESC`)]
);
var projectScoreHistory = pgTable(
  "project_score_history",
  {
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    compositeSignalScore: numeric("composite_signal_score", { precision: 5, scale: 2, mode: "number" }).notNull(),
    securityTrustIndex: numeric("security_trust_index", { precision: 5, scale: 2, mode: "number" }).notNull(),
    totalReviews: integer("total_reviews").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [primaryKey({ columns: [t.projectId, t.day] })]
);
var flagTargetType = pgEnum("flag_target_type", ["review", "user", "security_report"]);
var flagStatus = pgEnum("flag_status", ["open", "resolved", "dismissed"]);
var moderationFlags = pgTable(
  "moderation_flags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    targetType: flagTargetType("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    note: varchar("note", { length: 1e3 }),
    status: flagStatus("status").notNull().default("open"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedBy: uuid("resolved_by").references(() => users.id, { onDelete: "set null" }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolutionNote: varchar("resolution_note", { length: 1e3 })
  },
  (t) => [
    index("idx_flags_status").on(t.status, t.createdAt),
    index("idx_flags_target").on(t.targetType, t.targetId)
  ]
);
var userBans = pgTable(
  "user_bans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    reason: varchar("reason", { length: 500 }).notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Null means permanent. */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedBy: uuid("revoked_by").references(() => users.id, { onDelete: "set null" })
  },
  (t) => [index("idx_user_bans_user").on(t.userId, t.createdAt)]
);
var ipBans = pgTable(
  "ip_bans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cidr: cidr("cidr").notNull(),
    reason: varchar("reason", { length: 500 }).notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedBy: uuid("revoked_by").references(() => users.id, { onDelete: "set null" })
  },
  (t) => [index("idx_ip_bans_cidr").using("gist", t.cidr.op("inet_ops"))]
);
var ipEvent = pgEnum("ip_event", ["sign_in", "review", "security_report", "project", "release"]);
var userIpEvents = pgTable(
  "user_ip_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    ip: inet("ip").notNull(),
    event: ipEvent("event").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    index("idx_ip_events_user").on(t.userId, t.createdAt),
    index("idx_ip_events_ip").using("gist", t.ip.op("inet_ops")),
    index("idx_ip_events_created_at").on(t.createdAt)
  ]
);
var moderationActions = pgTable(
  "moderation_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    action: varchar("action", { length: 48 }).notNull(),
    targetType: varchar("target_type", { length: 32 }).notNull(),
    targetId: uuid("target_id"),
    note: varchar("note", { length: 1e3 }),
    metadata: jsonb("metadata").$type().notNull().default({}),
    ip: inet("ip"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    index("idx_mod_actions_created_at").on(t.createdAt),
    index("idx_mod_actions_target").on(t.targetType, t.targetId),
    index("idx_mod_actions_actor").on(t.actorId, t.createdAt)
  ]
);
var siteSettings = pgTable("site_settings", {
  key: varchar("key", { length: 64 }).primaryKey(),
  value: jsonb("value").notNull(),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
});

// src/lib/constants.ts
var PROJECT_TYPES = ["decomp", "recomp", "port", "mod", "plugin"];
var TARGET_OS = ["windows", "linux_steamos", "macos", "android", "other"];
var CPU_ARCH = ["x86_64", "arm64", "other"];
var REPO_HOSTS = ["github.com", "gitlab.com", "codeberg.org"];
var EVIDENCE_HOSTS = [
  "www.virustotal.com",
  "virustotal.com",
  "www.hybrid-analysis.com",
  "any.run"
];
var REVIEW_TAGS = [
  "60fps",
  "zero_input_lag",
  "rollback_netcode",
  "widescreen",
  "frame_accurate",
  "training_mode",
  "controller_support",
  "high_res",
  "easy_setup",
  "stable",
  "audio_issues",
  "crashes"
];
var SECURITY_BEHAVIORS = [
  "unauthorized_network",
  "file_dropper",
  "obfuscated_binary",
  "credential_access",
  "persistence",
  "other"
];
var RECALCULATE_QUEUE = "scores";
var TELEMETRY_QUEUE = "telemetry";

// src/lib/db.ts
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";

// src/lib/env.ts
import { z } from "zod";
var optional = z.string().optional().transform((v) => v && v.length > 0 ? v : void 0);
var flag = z.union([z.literal(""), z.stringbool()]).optional().transform((v) => v === true);
var envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  AUTH_SECRET: optional,
  AUTH_URL: optional,
  AUTH_GITHUB_ID: optional,
  AUTH_GITHUB_SECRET: optional,
  AUTH_GITLAB_ID: optional,
  AUTH_GITLAB_SECRET: optional,
  AUTH_DISCORD_ID: optional,
  AUTH_DISCORD_SECRET: optional,
  AUTH_STEAM_ENABLED: flag,
  STEAM_WEB_API_KEY: optional,
  EMAIL_SERVER: optional,
  EMAIL_FROM: optional,
  GITHUB_API_TOKEN: optional,
  GITLAB_API_TOKEN: optional,
  VIRUSTOTAL_API_KEY: optional,
  /** Twitch app credentials for the IGDB fallback game catalog; both or neither. */
  IGDB_CLIENT_ID: optional,
  IGDB_CLIENT_SECRET: optional,
  /** Proxies in front of the app that append to X-Forwarded-For; 0 disables IP capture and IP bans. */
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  IP_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(90)
});
var cached;
function env() {
  if (!cached) {
    const parsed = envSchema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error(`Invalid environment: ${z.prettifyError(parsed.error)}`);
    }
    cached = parsed.data;
  }
  return cached;
}

// src/lib/db.ts
var globalForDb = globalThis;
function sql2() {
  if (!globalForDb.sql) {
    globalForDb.sql = postgres(env().DATABASE_URL, { max: 10, idle_timeout: 30 });
  }
  return globalForDb.sql;
}
function db() {
  if (!globalForDb.db) {
    globalForDb.db = drizzle(sql2(), { schema: schema_exports });
  }
  return globalForDb.db;
}

// src/lib/migrate.ts
import postgres2 from "postgres";
import { drizzle as drizzle2 } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
async function runMigrations(databaseUrl, migrationsFolder = "drizzle/migrations") {
  const client = postgres2(databaseUrl, { max: 1, onnotice: () => {
  } });
  try {
    await migrate(drizzle2(client), { migrationsFolder });
  } finally {
    await client.end();
  }
}

// src/lib/services/access.ts
import { and as and3, gt as gt2, isNull as isNull2, lt, or as or2, sql as sql4 } from "drizzle-orm";

// src/lib/services/mutations.ts
import { and as and2, eq as eq2, gt, inArray, isNotNull, isNull, or, sql as sql3 } from "drizzle-orm";

// src/lib/auth/tiering.ts
import { z as z2 } from "zod";
var githubProfile = z2.object({
  id: z2.union([z2.number(), z2.string()]),
  login: z2.string(),
  created_at: z2.string().optional(),
  public_repos: z2.number().optional()
});
var gitlabProfile = z2.object({
  id: z2.union([z2.number(), z2.string()]),
  username: z2.string(),
  created_at: z2.string().optional()
});
var discordProfile = z2.object({ id: z2.string(), username: z2.string() });
var steamProfile = z2.object({
  steamid: z2.string().regex(/^\d{17}$/),
  personaname: z2.string().nullish(),
  customurl: z2.string().nullish(),
  timecreated: z2.number().int().positive().nullish()
});

// src/lib/queue/client.ts
import { Queue } from "bullmq";
function queueConnection() {
  return { url: env().REDIS_URL, maxRetriesPerRequest: null };
}
var globalForQueues = globalThis;
var defaultJobOptions = {
  attempts: 3,
  backoff: { type: "exponential", delay: 2e3 },
  removeOnComplete: { count: 500 },
  removeOnFail: { count: 1e3 }
};
function scoresQueue() {
  globalForQueues.scoresQueue ??= new Queue(RECALCULATE_QUEUE, {
    connection: queueConnection(),
    defaultJobOptions
  });
  return globalForQueues.scoresQueue;
}
function telemetryQueue() {
  globalForQueues.telemetryQueue ??= new Queue(TELEMETRY_QUEUE, {
    connection: queueConnection(),
    defaultJobOptions
  });
  return globalForQueues.telemetryQueue;
}
var DEBOUNCE_MS = 1500;
async function enqueueRecalculate(projectId) {
  await scoresQueue().add(
    "recalculate-project",
    { projectId },
    {
      delay: DEBOUNCE_MS,
      deduplication: {
        id: `recalc:${projectId}`,
        ttl: DEBOUNCE_MS,
        extend: true,
        replace: true,
        keepLastIfActive: true
      }
    }
  );
}
async function enqueueTelemetrySync(projectId, releaseId) {
  const id = releaseId ? `telemetry:${projectId}:${releaseId}` : `telemetry:${projectId}`;
  await telemetryQueue().add("sync-repo-telemetry", { projectId }, { deduplication: { id, ttl: 6e4 } });
}

// src/lib/redis.ts
import { Redis } from "ioredis";

// src/lib/rateLimit.ts
var RATE_LIMITS = {
  search: { limit: 60, windowMs: 6e4 },
  createProject: { limit: 5, windowMs: 24 * 36e5 },
  publishRelease: { limit: 20, windowMs: 24 * 36e5 },
  submitReview: { limit: 10, windowMs: 36e5 },
  securityReport: { limit: 5, windowMs: 24 * 36e5 },
  linkFork: { limit: 20, windowMs: 36e5 },
  repoPreview: { limit: 20, windowMs: 6e5 },
  gameSearch: { limit: 60, windowMs: 6e4 },
  steamLogin: { limit: 20, windowMs: 6e5 }
};

// src/lib/validation/schemas.ts
import { z as z3 } from "zod";
function isAllowlistedHttpsUrl(value, hosts) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === "https:" && url.username === "" && url.password === "" && url.port === "" && hosts.includes(url.hostname);
}
var allowlistedUrl = (hosts, label) => z3.string().trim().max(500).refine((v) => isAllowlistedHttpsUrl(v, hosts), {
  message: `${label} must be an https URL on ${hosts.join(", ")}`
});
var repoUrlSchema = z3.string().trim().max(500).refine(
  (v) => isAllowlistedHttpsUrl(v, REPO_HOSTS) && new URL(v).pathname.split("/").filter(Boolean).length >= 2,
  { message: `repo_url must be an https owner/repository URL on ${REPO_HOSTS.join(", ")}` }
);
var evidenceUrlSchema = allowlistedUrl(EVIDENCE_HOSTS, "evidence_url");
var slugSchema = z3.string().min(2).max(140).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "slug must be lowercase kebab-case");
var sha256Schema = z3.string().trim().toLowerCase().regex(/^[a-f0-9]{64}$/, "sha256 must be 64 hex characters");
var ratingSchema = z3.number().min(1).max(5).refine((v) => Number.isInteger(v * 2), { message: "ratings use 0.5 steps" });
var projectTypeSchema = z3.enum(PROJECT_TYPES);
var targetOsSchema = z3.enum(TARGET_OS);
var cpuArchSchema = z3.enum(CPU_ARCH);
var gameVersionSchema = z3.string().trim().max(80).regex(/^[\p{L}\p{N} .,:;/()'+&#_-]*$/u, "game version may only contain letters, digits, spaces and . , : ; / ( ) ' + & # _ -").transform((v) => v.replace(/\s+/g, " ") || void 0).optional();
var createProjectSchema = z3.strictObject({
  gameId: z3.uuid(),
  parentProjectId: z3.uuid().optional(),
  slug: slugSchema,
  name: z3.string().trim().min(2).max(200),
  summary: z3.string().trim().min(10).max(280),
  type: projectTypeSchema,
  gameVersion: gameVersionSchema,
  repoUrl: repoUrlSchema.optional(),
  isOpenSource: z3.boolean().default(false),
  isAssetFree: z3.boolean().default(true),
  aiAssistedTag: z3.boolean().default(false)
});
var platformChoice = z3.string().trim().min(1).max(40).optional();
var gameChoiceSchema = z3.discriminatedUnion("kind", [
  z3.strictObject({ kind: z3.literal("local"), id: z3.uuid() }),
  z3.strictObject({
    kind: z3.literal("wikidata"),
    qid: z3.string().regex(/^Q[1-9][0-9]{0,12}$/, "invalid Wikidata ID"),
    platform: platformChoice
  }),
  z3.strictObject({ kind: z3.literal("igdb"), id: z3.number().int().positive().max(2147483647), platform: platformChoice })
]);
var submitProjectSchema = createProjectSchema.omit({ gameId: true, isOpenSource: true, isAssetFree: true, aiAssistedTag: true }).extend({
  game: gameChoiceSchema,
  isAssetFree: z3.boolean({ error: "Say whether the project ships copyrighted game assets." }),
  aiAssistedTag: z3.boolean({ error: "Say whether the project is AI-assisted." })
});
var repoPreviewSchema = z3.strictObject({ repoUrl: repoUrlSchema });
var gameSearchSchema = z3.strictObject({ q: z3.string().trim().min(2).max(100) });
var slugCheckSchema = z3.strictObject({ slug: slugSchema });
var createReleaseSchema = z3.strictObject({
  projectId: z3.uuid(),
  versionTag: z3.string().trim().min(1).max(64).regex(/^[A-Za-z0-9._+-]+$/, "version tag may only contain letters, digits, . _ + -"),
  sha256Hash: sha256Schema.optional()
});
var createReviewSchema = z3.strictObject({
  releaseId: z3.uuid(),
  os: targetOsSchema,
  arch: cpuArchSchema.default("x86_64"),
  hardwareNotes: z3.string().trim().max(160).optional(),
  performanceScore: ratingSchema,
  originalityScore: ratingSchema,
  completenessScore: ratingSchema,
  setupEaseScore: ratingSchema,
  tags: z3.array(z3.enum(REVIEW_TAGS)).max(3).default([]).refine((t) => new Set(t).size === t.length, { message: "tags must be unique" }),
  body: z3.string().trim().max(4e3).optional()
});
var createSecurityReportSchema = z3.strictObject({
  releaseId: z3.uuid(),
  behaviorCategory: z3.enum(SECURITY_BEHAVIORS),
  evidenceUrl: evidenceUrlSchema,
  description: z3.string().trim().min(20).max(4e3)
});
var MODERATION_OUTCOMES = ["verified_threat", "false_positive", "resolved_in_newer_release"];
var REPORT_TRANSITIONS = [...MODERATION_OUTCOMES, "pending_verification"];
var moderateSecurityReportSchema = z3.strictObject({
  reportId: z3.uuid(),
  status: z3.enum(REPORT_TRANSITIONS),
  note: z3.string().trim().max(500).optional()
});
var linkForkParentSchema = z3.strictObject({
  projectId: z3.uuid(),
  parentProjectId: z3.uuid()
});
var csvEnum = (values) => z3.string().optional().transform((v) => v ? v.split(",").filter(Boolean) : []).pipe(z3.array(z3.enum(values)).max(values.length));
var projectSearchSchema = z3.object({
  q: z3.string().trim().max(100).optional().default(""),
  type: csvEnum(PROJECT_TYPES),
  os: csvEnum(TARGET_OS),
  hideLowOriginality: z3.enum(["true", "false", "1", "0"]).optional().transform((v) => v === "true" || v === "1"),
  limit: z3.coerce.number().int().min(1).max(50).default(24)
});
var USER_ROLES = ["user", "moderator", "admin"];
var VERIFICATION_TIERS = [
  "tier_0_unverified",
  "tier_1_community",
  "tier_2_developer",
  "tier_3_maintainer"
];
var FLAG_TARGET_TYPES = ["review", "user", "security_report"];
var BAN_DURATIONS = ["1d", "7d", "30d", "90d", "permanent", "custom"];
var DURATION_DAYS = { "1d": 1, "7d": 7, "30d": 30, "90d": 90 };
var MIN_IPV4_PREFIX = 16;
var MIN_IPV6_PREFIX = 32;
var IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
var IPV6 = /^[0-9a-f:]+(:\d+\.\d+\.\d+\.\d+)?$/i;
function ipVersion(ip) {
  if (IPV4.test(ip)) return 4;
  if (IPV6.test(ip) && ip.includes(":") && (ip.match(/::/g) ?? []).length <= 1 && ip.split(":").length <= 8) {
    return 6;
  }
  return 0;
}
var cidrSchema = z3.string().trim().toLowerCase().max(64).transform((value, ctx) => {
  const [ip = "", prefixRaw, ...rest] = value.split("/");
  const version = ipVersion(ip);
  if (!version || rest.length > 0) {
    ctx.addIssue({ code: "custom", message: "Enter an IPv4/IPv6 address or CIDR range." });
    return z3.NEVER;
  }
  const max = version === 4 ? 32 : 128;
  const min = version === 4 ? MIN_IPV4_PREFIX : MIN_IPV6_PREFIX;
  const prefix = prefixRaw === void 0 ? max : Number(prefixRaw);
  if (!/^\d{1,3}$/.test(prefixRaw ?? String(max)) || prefix > max) {
    ctx.addIssue({ code: "custom", message: `Prefix must be between /${min} and /${max}.` });
    return z3.NEVER;
  }
  if (prefix < min) {
    ctx.addIssue({ code: "custom", message: `Ranges wider than /${min} are not allowed for IPv${version}.` });
    return z3.NEVER;
  }
  return `${ip}/${prefix}`;
});
var optionalNote = (max) => z3.string().trim().max(max).transform((v) => v || void 0).optional();
var reasonSchema = z3.string().trim().min(3, "Give a reason (3+ characters).").max(500);
var idList = z3.array(z3.uuid()).min(1).max(100);
var expiringBan = {
  duration: z3.enum(BAN_DURATIONS),
  until: z3.iso.datetime({ offset: true }).optional()
};
function resolveExpiry(input, ctx) {
  if (input.duration === "permanent") return null;
  if (input.duration === "custom") {
    const until = input.until ? new Date(input.until) : null;
    if (!until || Number.isNaN(until.getTime()) || until.getTime() <= Date.now()) {
      ctx.addIssue({ code: "custom", path: ["until"], message: "Pick an expiry in the future." });
      return null;
    }
    return until;
  }
  return new Date(Date.now() + DURATION_DAYS[input.duration] * 864e5);
}
var removeReviewSchema = z3.strictObject({ reviewIds: idList, reason: reasonSchema });
var restoreReviewSchema = z3.strictObject({ reviewIds: idList, note: optionalNote(500) });
var purgeReviewSchema = z3.strictObject({
  reviewIds: idList,
  confirm: z3.literal("PURGE", { message: "Type PURGE to confirm." })
});
var flagSchema = z3.strictObject({
  targetType: z3.enum(FLAG_TARGET_TYPES),
  targetIds: idList,
  note: optionalNote(1e3)
});
var resolveFlagSchema = z3.strictObject({
  flagIds: idList,
  status: z3.enum(["resolved", "dismissed"]),
  note: optionalNote(1e3)
});
var banUserSchema = z3.strictObject({
  userId: z3.uuid(),
  reason: reasonSchema,
  ...expiringBan,
  removeReviews: z3.boolean().default(false)
}).transform(({ duration, until, ...rest }, ctx) => ({ ...rest, expiresAt: resolveExpiry({ duration, until }, ctx) }));
var unbanUserSchema = z3.strictObject({ userId: z3.uuid(), note: optionalNote(500) });
var ipBanSchema = z3.strictObject({ cidr: cidrSchema, reason: reasonSchema, ...expiringBan }).transform(({ duration, until, ...rest }, ctx) => ({ ...rest, expiresAt: resolveExpiry({ duration, until }, ctx) }));
var ipUnbanSchema = z3.strictObject({ banId: z3.uuid(), note: optionalNote(500) });
var setRoleSchema = z3.strictObject({ userId: z3.uuid(), role: z3.enum(USER_ROLES) });
var siteSettingsSchema = z3.strictObject({
  readOnlyMode: z3.boolean(),
  registrationsOpen: z3.boolean(),
  announcementBanner: z3.string().trim().max(280),
  minReviewTier: z3.enum(VERIFICATION_TIERS)
});
var updateSiteSettingsSchema = siteSettingsSchema.partial();
var page = z3.coerce.number().int().min(1).max(1e4).catch(1);
var search = z3.string().trim().max(100).catch("");
var adminReviewsQuerySchema = z3.object({
  q: search,
  status: z3.enum(["visible", "removed", "all"]).catch("visible"),
  flagged: z3.enum(["1", ""]).catch(""),
  user: z3.uuid().optional().catch(void 0),
  page
});
var adminReportsQuerySchema = z3.object({
  q: search,
  status: z3.enum(["open", "all", "pending_verification", "verified_threat", "resolved_in_newer_release", "false_positive"]).catch("open"),
  page
});
var adminFlagsQuerySchema = z3.object({
  status: z3.enum(["open", "resolved", "dismissed", "all"]).catch("open"),
  type: z3.enum([...FLAG_TARGET_TYPES, "all"]).catch("all"),
  page
});
var adminUsersQuerySchema = z3.object({
  q: search,
  role: z3.enum([...USER_ROLES, "staff", "all"]).catch("all"),
  banned: z3.enum(["1", ""]).catch(""),
  page
});
var adminAuditQuerySchema = z3.object({
  q: search,
  target: z3.uuid().optional().catch(void 0),
  page
});
var adminIpBansQuerySchema = z3.object({
  status: z3.enum(["active", "all"]).catch("active"),
  page
});
var adminGamesQuerySchema = z3.object({
  q: search,
  linked: z3.enum(["all", "unlinked"]).catch("all"),
  page
});
var qidField = z3.string().trim().toUpperCase().regex(/^(Q[1-9][0-9]{0,12})?$/, "Wikidata IDs look like Q5230754").transform((v) => v || null);
var igdbField = z3.union([z3.literal(""), z3.coerce.number().int().positive().max(2147483647)]).transform((v) => v === "" ? null : v);
var gameFields = {
  title: z3.string().trim().min(1).max(200),
  originalPlatform: z3.string().trim().min(1).max(40),
  releaseYear: z3.union([z3.literal(""), z3.coerce.number().int().min(1950).max(2100)]).transform((v) => v === "" ? null : v),
  wikidataId: qidField,
  igdbId: igdbField
};
var createGameSchema = z3.strictObject({ ...gameFields, note: optionalNote(500) });
var updateGameSchema = z3.strictObject({ gameId: z3.uuid(), ...gameFields, note: optionalNote(500) });
var mergeGamesSchema = z3.strictObject({ sourceId: z3.uuid(), targetId: z3.uuid(), note: optionalNote(500) }).refine((v) => v.sourceId !== v.targetId, { message: "Pick two different games.", path: ["targetId"] });

// src/lib/repoUrl.ts
var SEGMENT = /^[A-Za-z0-9._-]+$/;
function parseRepoUrl(value) {
  if (!isAllowlistedHttpsUrl(value, REPO_HOSTS)) return null;
  const url = new URL(value);
  const parts = url.pathname.replace(/\.git$/, "").split("/").filter(Boolean);
  if (parts.length < 2 || !parts.every((p) => SEGMENT.test(p) && p !== "." && p !== "..")) {
    return null;
  }
  const host = url.hostname;
  if (host === "gitlab.com") {
    const dash = parts.indexOf("-");
    const path = dash === -1 ? parts : parts.slice(0, dash);
    if (path.length < 2) return null;
    return { host, owner: path.slice(0, -1).join("/"), repo: path.at(-1) };
  }
  return { host, owner: parts[0], repo: parts[1] };
}

// src/lib/scoring/weights.ts
var TIER_MULTIPLIER = {
  tier_0_unverified: 0.4,
  tier_1_community: 1,
  tier_2_developer: 1.6,
  tier_3_maintainer: 1.6
};
var BOOSTED_TIER_MULTIPLIER = {
  ...TIER_MULTIPLIER,
  tier_2_developer: 2,
  tier_3_maintainer: 2
};
var ACCOUNT_AGE_RAMP_DAYS = 180;
var HELPFULNESS_CAP = 0.25;
var VERSION_DECAY_LAMBDA = 0.35;
var MS_PER_DAY = 864e5;
function accountAgeDays(createdAt, now = /* @__PURE__ */ new Date()) {
  return Math.max(0, (now.getTime() - createdAt.getTime()) / MS_PER_DAY);
}
function accountAgeFactor(ageDays) {
  return Math.min(1, 0.5 + 0.5 * (Math.max(0, ageDays) / ACCOUNT_AGE_RAMP_DAYS));
}
function helpfulnessBonus(helpfulUpvotes) {
  return Math.min(HELPFULNESS_CAP, 0.05 * Math.log(1 + Math.max(0, helpfulUpvotes)));
}
function userTrustWeight(input) {
  if (input.isProjectMaintainer) return 0;
  const table = input.boosted ? BOOSTED_TIER_MULTIPLIER : TIER_MULTIPLIER;
  return table[input.tier] * accountAgeFactor(input.accountAgeDays) + helpfulnessBonus(input.helpfulUpvotes ?? 0);
}
function versionDecay(releasesPublishedAfter) {
  return Math.exp(-VERSION_DECAY_LAMBDA * Math.max(0, releasesPublishedAfter));
}

// src/lib/auth/permissions.ts
var PERMISSIONS = [
  "admin.access",
  "audit.view",
  "review.remove",
  "review.restore",
  "review.purge",
  "flag.create",
  "flag.resolve",
  "report.moderate",
  "report.reopen",
  "user.ban",
  "user.ban_staff",
  "ip.view",
  "ip.ban",
  "role.grant",
  "settings.edit",
  "game.edit",
  "game.merge"
];
var MODERATOR = [
  "admin.access",
  "audit.view",
  "review.remove",
  "review.restore",
  "flag.create",
  "flag.resolve",
  "report.moderate",
  "user.ban",
  "game.edit"
];
var GRANTS = {
  user: /* @__PURE__ */ new Set(),
  moderator: new Set(MODERATOR),
  admin: new Set(PERMISSIONS)
};

// src/lib/services/releases.ts
import { and, eq, ne } from "drizzle-orm";
async function publishRelease(db2, input) {
  return db2.transaction(async (tx) => {
    const [existing] = await tx.select({ id: projectReleases.id }).from(projectReleases).where(
      and(
        eq(projectReleases.projectId, input.projectId),
        eq(projectReleases.versionTag, input.versionTag)
      )
    ).limit(1);
    if (existing) return null;
    await tx.update(projectReleases).set({ isLatest: false }).where(and(eq(projectReleases.projectId, input.projectId), eq(projectReleases.isLatest, true)));
    const [release] = await tx.insert(projectReleases).values({
      projectId: input.projectId,
      versionTag: input.versionTag,
      sha256Hash: input.sha256Hash ?? null,
      isLatest: true,
      releasedAt: input.releasedAt ?? /* @__PURE__ */ new Date()
    }).returning();
    return release;
  });
}
var CLEAN_SCAN_NOTE = "Cleared by clean VirusTotal scan of a newer release";
async function resolveThreatsAfterCleanScan(db2, projectId, latestReleaseId) {
  const rows = await db2.update(securityReports).set({ status: "resolved_in_newer_release", moderatedAt: /* @__PURE__ */ new Date(), moderatorNote: CLEAN_SCAN_NOTE }).where(
    and(
      eq(securityReports.projectId, projectId),
      ne(securityReports.releaseId, latestReleaseId),
      eq(securityReports.status, "verified_threat")
    )
  ).returning({ id: securityReports.id });
  return rows.length;
}

// src/lib/services/access.ts
async function purgeIpEvents(db2, retentionDays) {
  const rows = await db2.delete(userIpEvents).where(lt(userIpEvents.createdAt, sql4`now() - make_interval(days => ${retentionDays})`)).returning({ id: userIpEvents.id });
  return rows.length;
}

// src/worker/jobs/recalculateScores.ts
import { and as and4, eq as eq3, isNull as isNull3, sql as sql5 } from "drizzle-orm";

// src/lib/scoring/bayesian.ts
var PRIOR_MEAN = 3.2;
var CONFIDENCE_WEIGHT = 5;
function bayesianAverage(samples, prior = PRIOR_MEAN, confidence = CONFIDENCE_WEIGHT) {
  let weightedSum = 0;
  let weightTotal = 0;
  for (const { weight, rating } of samples) {
    if (!(weight > 0)) continue;
    weightedSum += weight * rating;
    weightTotal += weight;
  }
  return (confidence * prior + weightedSum) / (confidence + weightTotal);
}
function securityGate(sti) {
  if (sti >= 60) return 1;
  if (sti >= 30) return 0.5;
  return 0.1;
}
var LOW_ORIGINALITY_THRESHOLD = 2.5;
function slopDampener(originality) {
  return originality < LOW_ORIGINALITY_THRESHOLD ? 0.65 : 1;
}
var SIGNAL_WEIGHTS = {
  performance: 0.35,
  originality: 0.3,
  completeness: 0.25,
  setupEase: 0.1
};
var DIMENSIONS = Object.keys(SIGNAL_WEIGHTS);
function compositeSignalScore(s, sti) {
  const blended = DIMENSIONS.reduce((sum, d) => sum + SIGNAL_WEIGHTS[d] * s[d], 0);
  return blended * 20 * securityGate(sti) * slopDampener(s.originality);
}
function sentimentBadge(signal, totalReviews) {
  if (totalReviews === 0) return "Unrated";
  if (signal >= 85) return "Overwhelmingly Positive";
  if (signal >= 72) return "Very Positive";
  if (signal >= 60) return "Positive";
  if (signal >= 45) return "Mixed";
  if (signal >= 30) return "Negative";
  return "Overwhelmingly Negative";
}
function round(value, decimals) {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

// src/lib/scoring/securityIndex.ts
function sourceBaseline(s) {
  return 40 + (s.isOpenSource ? 20 : 0) + (s.hasCiBuilds ? 10 : 0) + (s.isAssetFree ? 5 : 0);
}
function vtVerdict(maliciousCount) {
  if (maliciousCount == null) return "unscanned";
  if (maliciousCount === 0) return "clean";
  if (maliciousCount <= 3) return "heuristic";
  return "detected";
}
function vtModifier(maliciousCount) {
  switch (vtVerdict(maliciousCount)) {
    case "clean":
      return 25;
    case "detected":
      return Math.max(-30, -10 * (maliciousCount - 3));
    default:
      return 0;
  }
}
function flagPenalty(flags) {
  return flags.filter((f) => f.status === "verified_threat").reduce((sum, f) => sum + 50 * f.reviewerWeight, 0);
}
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
function securityTrustIndex(input) {
  return clamp(
    sourceBaseline(input) + vtModifier(input.latestVtMaliciousCount) - flagPenalty(input.flags),
    0,
    100
  );
}

// src/lib/scoring/aggregate.ts
function releasesAfterMap(releases) {
  const times = releases.map((r) => r.releasedAt.getTime());
  return new Map(
    releases.map((r) => [r.id, times.filter((t) => t > r.releasedAt.getTime()).length])
  );
}
function aggregateProject(input) {
  const now = input.now ?? /* @__PURE__ */ new Date();
  const decayByRelease = releasesAfterMap(input.releases);
  const perf = [];
  const orig = [];
  const comp = [];
  const setup = [];
  const tagWeights = /* @__PURE__ */ new Map();
  const osAcc = /* @__PURE__ */ new Map();
  for (const r of input.reviews) {
    const userInput = {
      tier: r.user.tier,
      accountAgeDays: accountAgeDays(r.user.accountCreatedAt, now),
      helpfulUpvotes: r.helpfulUpvotes,
      isProjectMaintainer: input.maintainerUserId !== null && r.userId === input.maintainerUserId
    };
    const decay = versionDecay(decayByRelease.get(r.releaseId) ?? 0);
    const w = userTrustWeight(userInput) * decay;
    const wOrig = userTrustWeight({ ...userInput, boosted: true }) * decay;
    if (w <= 0) continue;
    perf.push({ weight: w, rating: r.performanceScore });
    orig.push({ weight: wOrig, rating: r.originalityScore });
    comp.push({ weight: w, rating: r.completenessScore });
    setup.push({ weight: w, rating: r.setupEaseScore });
    for (const tag of r.tags) tagWeights.set(tag, (tagWeights.get(tag) ?? 0) + w);
    const overall = (r.performanceScore + r.originalityScore + r.completenessScore + r.setupEaseScore) / 4;
    const acc = osAcc.get(r.os) ?? { sum: 0, weight: 0, count: 0 };
    acc.sum += overall * w;
    acc.weight += w;
    acc.count += 1;
    osAcc.set(r.os, acc);
  }
  const dims = {
    performance: bayesianAverage(perf),
    originality: bayesianAverage(orig),
    completeness: bayesianAverage(comp),
    setupEase: bayesianAverage(setup)
  };
  const latest = input.releases.find((r) => r.isLatest) ?? null;
  const sti = securityTrustIndex({
    isOpenSource: input.isOpenSource,
    hasCiBuilds: input.hasCiBuilds,
    isAssetFree: input.isAssetFree,
    latestVtMaliciousCount: latest?.vtMaliciousCount,
    flags: input.flags
  });
  const signal = compositeSignalScore(dims, sti);
  const totalReviews = perf.length;
  const osBreakdown = {};
  for (const [os, acc] of osAcc) {
    osBreakdown[os] = { avg: round(acc.sum / acc.weight, 1), count: acc.count };
  }
  const topTags = [...tagWeights.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([tag]) => tag);
  return {
    totalReviews,
    weightedPerformance: round(dims.performance, 2),
    weightedOriginality: round(dims.originality, 2),
    weightedCompleteness: round(dims.completeness, 2),
    weightedSetupEase: round(dims.setupEase, 2),
    securityTrustIndex: round(sti, 2),
    compositeSignalScore: round(signal, 2),
    sentimentBadge: sentimentBadge(signal, totalReviews),
    topTags,
    osBreakdown
  };
}

// src/worker/jobs/recalculateScores.ts
async function recalculateProject(db2, projectId) {
  const [project] = await db2.select().from(projects).where(eq3(projects.id, projectId)).limit(1);
  if (!project) return null;
  const [releaseRows, reviewRows, flagRows] = await Promise.all([
    db2.select({
      id: projectReleases.id,
      releasedAt: projectReleases.releasedAt,
      isLatest: projectReleases.isLatest,
      vtMaliciousCount: projectReleases.vtMaliciousCount
    }).from(projectReleases).where(eq3(projectReleases.projectId, projectId)),
    db2.select({
      userId: reviews.userId,
      releaseId: reviews.releaseId,
      os: reviews.os,
      arch: reviews.arch,
      performanceScore: reviews.performanceScore,
      originalityScore: reviews.originalityScore,
      completenessScore: reviews.completenessScore,
      setupEaseScore: reviews.setupEaseScore,
      tags: reviews.tags,
      helpfulUpvotes: reviews.helpfulUpvotes,
      tier: users.tier,
      accountCreatedAt: sql5`COALESCE(${users.oauthAccountCreatedAt}, ${users.createdAt})`.mapWith(
        (v) => new Date(v)
      )
    }).from(reviews).innerJoin(users, eq3(users.id, reviews.userId)).where(and4(eq3(reviews.projectId, projectId), isNull3(reviews.removedAt))),
    db2.select({
      releaseId: securityReports.releaseId,
      status: securityReports.status,
      reviewerWeight: securityReports.reviewerWeight
    }).from(securityReports).where(eq3(securityReports.projectId, projectId))
  ]);
  const summary = aggregateProject({
    isOpenSource: project.isOpenSource,
    hasCiBuilds: project.hasCiBuilds,
    isAssetFree: project.isAssetFree,
    maintainerUserId: project.maintainerUserId,
    releases: releaseRows,
    reviews: reviewRows.map((r) => ({
      ...r,
      user: { tier: r.tier, accountCreatedAt: r.accountCreatedAt }
    })),
    flags: flagRows
  });
  const values = { ...summary, updatedAt: /* @__PURE__ */ new Date() };
  const snapshot = {
    compositeSignalScore: summary.compositeSignalScore,
    securityTrustIndex: summary.securityTrustIndex,
    totalReviews: summary.totalReviews
  };
  await db2.transaction(async (tx) => {
    await tx.insert(projectScoreSummaries).values({ projectId, ...values }).onConflictDoUpdate({ target: projectScoreSummaries.projectId, set: values });
    await tx.insert(projectScoreHistory).values({ projectId, day: sql5`(now() AT TIME ZONE 'UTC')::date`, ...snapshot }).onConflictDoUpdate({
      target: [projectScoreHistory.projectId, projectScoreHistory.day],
      set: { ...snapshot, recordedAt: sql5`now()` }
    });
  });
  return summary;
}

// src/worker/jobs/syncRepoTelemetry.ts
import { and as and5, desc, eq as eq4, isNotNull as isNotNull2 } from "drizzle-orm";
import { z as z8 } from "zod";

// src/lib/forge/codeberg.ts
import { z as z5 } from "zod";

// src/lib/forge/client.ts
var FORGE_TIMEOUT_MS = 1e4;
function userAgent() {
  const site = env().AUTH_URL;
  return `com-rev-cutie/0.1 (${site ? `+${site}; ` : ""}project catalog bot)`;
}
var UpstreamError = class extends Error {
  constructor(host, status) {
    super(`GET ${host} failed: ${status}`);
    this.host = host;
    this.status = status;
  }
  host;
  status;
};
async function getJson(url, schema, headers3 = {}, opts = {}) {
  const res = await fetch(url, {
    method: opts.method ?? "GET",
    body: opts.body,
    headers: { Accept: "application/json", "User-Agent": userAgent(), ...headers3 },
    signal: AbortSignal.timeout(opts.timeoutMs ?? FORGE_TIMEOUT_MS),
    redirect: "error"
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new UpstreamError(new URL(url).host, res.status);
  return schema.parse(await res.json());
}

// src/lib/forge/types.ts
import { z as z4 } from "zod";
var README_MAX_BYTES = 8 * 1024;
var isoDate = z4.string().transform((s) => new Date(s));
var clippedText = (max) => z4.string().nullable().optional().transform((s) => s ? s.trim().slice(0, max) || null : null);
var topicList = z4.array(z4.string()).nullable().optional().transform((t) => (t ?? []).slice(0, 30).map((s) => s.slice(0, 50).toLowerCase()));
var tagName = z4.string().max(64);

// src/lib/forge/codeberg.ts
var base = (ref) => `https://codeberg.org/api/v1/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
var releaseShape = z5.object({
  tag_name: tagName,
  published_at: isoDate.nullable().optional()
});
async function fetchCodebergTelemetry(ref) {
  const [repo, release, woodpecker, forgejo] = await Promise.all([
    getJson(base(ref), z5.object({ updated_at: isoDate.nullable() }), {}),
    getJson(`${base(ref)}/releases/latest`, releaseShape, {}),
    getJson(`${base(ref)}/contents/.woodpecker.yml`, z5.object({ name: z5.string() }), {}),
    getJson(`${base(ref)}/contents/.forgejo/workflows`, z5.array(z5.object({ name: z5.string() })), {})
  ]);
  return {
    lastCommitAt: repo?.updated_at ?? null,
    isOpenSource: null,
    hasCiBuilds: woodpecker !== null || (forgejo?.length ?? 0) > 0,
    latestRelease: release ? { tag: release.tag_name, publishedAt: release.published_at ?? /* @__PURE__ */ new Date() } : null
  };
}
var repoShape = z5.object({
  name: z5.string().max(255),
  description: clippedText(1e3),
  topics: topicList,
  licenses: z5.array(z5.string()).nullable().optional(),
  fork: z5.boolean().optional().default(false),
  parent: z5.object({ html_url: z5.string() }).nullable().optional(),
  archived: z5.boolean().optional().default(false),
  default_branch: z5.string().max(255).nullable().optional()
});
var releasesShape = z5.array(
  z5.object({
    tag_name: tagName,
    published_at: z5.string().nullable().optional(),
    draft: z5.boolean().optional(),
    assets: z5.array(z5.object({ name: z5.string().max(255) })).optional().default([])
  })
);

// src/lib/forge/github.ts
import { z as z6 } from "zod";
function headers() {
  const token = env().GITHUB_API_TOKEN;
  const h = { "X-GitHub-Api-Version": "2022-11-28" };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}
var base2 = (ref) => `https://api.github.com/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
var releaseShape2 = z6.object({
  tag_name: tagName,
  published_at: isoDate.nullable().optional()
});
async function fetchGitHubTelemetry(ref) {
  const h = headers();
  const [repo, workflows, release] = await Promise.all([
    getJson(base2(ref), z6.object({ pushed_at: isoDate.nullable(), license: z6.object({}).loose().nullable() }), h),
    getJson(`${base2(ref)}/actions/workflows?per_page=1`, z6.object({ total_count: z6.number() }), h),
    getJson(`${base2(ref)}/releases/latest`, releaseShape2, h)
  ]);
  return {
    lastCommitAt: repo?.pushed_at ?? null,
    isOpenSource: repo ? repo.license !== null : null,
    hasCiBuilds: workflows ? workflows.total_count > 0 : null,
    latestRelease: release ? { tag: release.tag_name, publishedAt: release.published_at ?? /* @__PURE__ */ new Date() } : null
  };
}
var repoPreviewShape = z6.object({
  name: z6.string().max(200),
  description: clippedText(1e3),
  topics: topicList,
  license: z6.object({ spdx_id: z6.string().nullable().optional(), name: z6.string().nullable().optional() }).nullable(),
  fork: z6.boolean(),
  parent: z6.object({ html_url: z6.string() }).nullable().optional(),
  archived: z6.boolean().optional().default(false),
  default_branch: z6.string().max(255).nullable().optional()
});
var releasesShape2 = z6.array(
  z6.object({
    tag_name: tagName,
    published_at: z6.string().nullable().optional(),
    draft: z6.boolean().optional(),
    assets: z6.array(z6.object({ name: z6.string().max(255), digest: z6.string().nullable().optional() })).optional().default([])
  })
);

// src/lib/forge/gitlab.ts
import { z as z7 } from "zod";
function headers2() {
  const token = env().GITLAB_API_TOKEN;
  return token ? { "PRIVATE-TOKEN": token } : {};
}
var base3 = (ref) => `https://gitlab.com/api/v4/projects/${encodeURIComponent(`${ref.owner}/${ref.repo}`)}`;
async function fetchGitLabTelemetry(ref) {
  const h = headers2();
  const repo = await getJson(
    `${base3(ref)}?license=true`,
    z7.object({
      last_activity_at: isoDate.nullable(),
      default_branch: z7.string().nullable().optional(),
      license: z7.object({}).loose().nullable().optional()
    }),
    h
  );
  if (!repo) return { lastCommitAt: null, isOpenSource: null, hasCiBuilds: null, latestRelease: null };
  const [ciFile, releases] = await Promise.all([
    repo.default_branch ? getJson(
      `${base3(ref)}/repository/files/${encodeURIComponent(".gitlab-ci.yml")}?ref=${encodeURIComponent(repo.default_branch)}`,
      z7.object({ file_name: z7.string() }),
      h
    ) : null,
    getJson(
      `${base3(ref)}/releases?per_page=1`,
      z7.array(z7.object({ tag_name: tagName, released_at: isoDate.nullable().optional() })),
      h
    )
  ]);
  const first = releases?.[0];
  return {
    lastCommitAt: repo.last_activity_at,
    isOpenSource: repo.license != null,
    hasCiBuilds: ciFile !== null,
    latestRelease: first ? { tag: first.tag_name, publishedAt: first.released_at ?? /* @__PURE__ */ new Date() } : null
  };
}
var projectShape = z7.object({
  name: z7.string().max(255),
  path: z7.string().max(255),
  description: clippedText(1e3),
  topics: topicList,
  license: z7.object({ key: z7.string().nullable().optional(), name: z7.string().nullable().optional() }).nullable().optional(),
  forked_from_project: z7.object({ web_url: z7.string() }).nullable().optional(),
  archived: z7.boolean().optional().default(false),
  default_branch: z7.string().max(255).nullable().optional()
});
var releasesShape3 = z7.array(
  z7.object({
    tag_name: tagName,
    released_at: z7.string().nullable().optional(),
    assets: z7.object({ links: z7.array(z7.object({ name: z7.string().max(255) })).optional().default([]) }).optional()
  })
);

// src/lib/forge/index.ts
var TELEMETRY = {
  "github.com": fetchGitHubTelemetry,
  "gitlab.com": fetchGitLabTelemetry,
  "codeberg.org": fetchCodebergTelemetry
};
var fetchRepoTelemetry = (ref) => TELEMETRY[ref.host](ref);

// src/worker/jobs/syncRepoTelemetry.ts
var vtResponse = z8.object({
  data: z8.object({
    attributes: z8.object({
      last_analysis_stats: z8.record(z8.string(), z8.number())
    })
  })
});
async function lookupVirusTotal(sha256) {
  const key = env().VIRUSTOTAL_API_KEY;
  if (!key || !/^[a-f0-9]{64}$/.test(sha256)) return null;
  const body = await getJson(`https://www.virustotal.com/api/v3/files/${sha256}`, vtResponse, {
    "x-apikey": key
  });
  if (!body) return null;
  const stats = body.data.attributes.last_analysis_stats;
  const total = Object.values(stats).reduce((a, b) => a + b, 0);
  return { malicious: stats.malicious ?? 0, total };
}
async function syncRepoTelemetry(db2, projectId) {
  const [project] = await db2.select().from(projects).where(eq4(projects.id, projectId)).limit(1);
  if (!project) return { changed: false };
  let changed = false;
  const ref = project.repoUrl ? parseRepoUrl(project.repoUrl) : null;
  if (ref) {
    const t = await fetchRepoTelemetry(ref);
    const patch = {};
    if (t.lastCommitAt) patch.lastCommitAt = t.lastCommitAt;
    if (t.isOpenSource !== null && t.isOpenSource !== project.isOpenSource) patch.isOpenSource = t.isOpenSource;
    if (t.hasCiBuilds !== null && t.hasCiBuilds !== project.hasCiBuilds) patch.hasCiBuilds = t.hasCiBuilds;
    if (Object.keys(patch).length > 0) {
      await db2.update(projects).set(patch).where(eq4(projects.id, projectId));
      changed ||= patch.isOpenSource !== void 0 || patch.hasCiBuilds !== void 0;
    }
    if (t.latestRelease) {
      const created = await publishRelease(db2, {
        projectId,
        versionTag: t.latestRelease.tag,
        releasedAt: t.latestRelease.publishedAt
      });
      changed ||= created !== null;
    }
  }
  const [latest] = await db2.select().from(projectReleases).where(
    and5(
      eq4(projectReleases.projectId, projectId),
      eq4(projectReleases.isLatest, true),
      isNotNull2(projectReleases.sha256Hash)
    )
  ).orderBy(desc(projectReleases.releasedAt)).limit(1);
  if (latest?.sha256Hash) {
    const vt = await lookupVirusTotal(latest.sha256Hash);
    if (vt && vt.malicious !== latest.vtMaliciousCount) {
      await db2.update(projectReleases).set({ vtMaliciousCount: vt.malicious, vtTotalEngines: vt.total }).where(eq4(projectReleases.id, latest.id));
      changed = true;
    }
    if (vt?.malicious === 0 && await resolveThreatsAfterCleanScan(db2, projectId, latest.id) > 0) {
      changed = true;
    }
  }
  return { changed };
}

// src/worker/index.ts
var SWEEP_EVERY_MS = 6 * 60 * 60 * 1e3;
var PURGE_IP_EVERY_MS = 24 * 60 * 60 * 1e3;
async function main() {
  if (process.env.RUN_MIGRATIONS !== "false") {
    await runMigrations(env().DATABASE_URL);
    console.log("[worker] migrations up to date");
  }
  const scores = new Worker(
    RECALCULATE_QUEUE,
    async (job) => {
      const summary = await recalculateProject(db(), job.data.projectId);
      return summary ? { signal: summary.compositeSignalScore, sti: summary.securityTrustIndex } : null;
    },
    { connection: queueConnection(), concurrency: 4 }
  );
  const telemetry = new Worker(
    TELEMETRY_QUEUE,
    async (job) => {
      if (job.data.purgeIpEvents) {
        return { purged: await purgeIpEvents(db(), env().IP_RETENTION_DAYS) };
      }
      if (job.data.sweep) {
        const rows = await db().select({ id: projects.id }).from(projects).where(isNotNull3(projects.repoUrl));
        for (const { id } of rows) await enqueueTelemetrySync(id);
        return { queued: rows.length };
      }
      if (!job.data.projectId) return null;
      const result = await syncRepoTelemetry(db(), job.data.projectId);
      if (result.changed) await enqueueRecalculate(job.data.projectId);
      return result;
    },
    // Low concurrency keeps us well inside unauthenticated GitHub/GitLab/VT rate limits.
    { connection: queueConnection(), concurrency: 1, limiter: { max: 4, duration: 6e4 } }
  );
  await telemetryQueue().upsertJobScheduler(
    "telemetry-sweep",
    { every: SWEEP_EVERY_MS },
    { name: "telemetry-sweep", data: { sweep: true } }
  );
  await telemetryQueue().upsertJobScheduler(
    "purge-ip-events",
    { every: PURGE_IP_EVERY_MS },
    { name: "purge-ip-events", data: { purgeIpEvents: true } }
  );
  for (const w of [scores, telemetry]) {
    w.on("failed", (job, err) => console.error(`[worker] ${w.name}#${job?.id} failed:`, err.message));
    w.on("completed", (job) => console.log(`[worker] ${w.name}#${job.id} done`, JSON.stringify(job.returnvalue)));
  }
  console.log("[worker] listening on queues:", RECALCULATE_QUEUE, TELEMETRY_QUEUE);
  const shutdown = async (signal) => {
    console.log(`[worker] ${signal} received, draining...`);
    await Promise.allSettled([scores.close(), telemetry.close()]);
    await Promise.allSettled([scoresQueue().close(), telemetryQueue().close(), sql2().end()]);
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}
main().catch((err) => {
  console.error("[worker] fatal:", err);
  process.exit(1);
});
