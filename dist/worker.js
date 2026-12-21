var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/worker/index.ts
import { Worker } from "bullmq";
import { isNotNull as isNotNull2 } from "drizzle-orm";

// drizzle/schema.ts
var schema_exports = {};
__export(schema_exports, {
  accounts: () => accounts,
  cpuArch: () => cpuArch,
  games: () => games,
  projectReleases: () => projectReleases,
  projectScoreSummaries: () => projectScoreSummaries,
  projectType: () => projectType,
  projects: () => projects,
  reviews: () => reviews,
  securityFlagStatus: () => securityFlagStatus,
  securityReports: () => securityReports,
  sessions: () => sessions,
  targetOs: () => targetOs,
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
  varchar
} from "drizzle-orm/pg-core";
var verificationTier = pgEnum("verification_tier", [
  "tier_0_unverified",
  "tier_1_community",
  "tier_2_developer",
  "tier_3_maintainer"
]);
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
    session_state: text("session_state")
  },
  (t) => [primaryKey({ columns: [t.provider, t.providerAccountId] })]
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
    releaseYear: smallint("release_year")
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
    index("idx_projects_name_trgm").using("gin", sql`${t.name} gin_trgm_ops`)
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
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    unique("reviews_release_user_unique").on(t.releaseId, t.userId),
    index("idx_reviews_project_os").on(t.projectId, t.os),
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
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("idx_security_reports_release").on(t.releaseId, t.status)]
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
  EMAIL_SERVER: optional,
  EMAIL_FROM: optional,
  GITHUB_API_TOKEN: optional,
  GITLAB_API_TOKEN: optional,
  VIRUSTOTAL_API_KEY: optional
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
async function enqueueTelemetrySync(projectId) {
  await telemetryQueue().add(
    "sync-repo-telemetry",
    { projectId },
    { deduplication: { id: `telemetry:${projectId}`, ttl: 6e4 } }
  );
}

// src/worker/jobs/recalculateScores.ts
import { eq, sql as sql3 } from "drizzle-orm";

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
function compositeSignalScore(s, sti) {
  const blended = 0.35 * s.performance + 0.3 * s.originality + 0.25 * s.completeness + 0.1 * s.setupEase;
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
function flagPenalty(flags, latestReleaseId) {
  if (!latestReleaseId) return 0;
  return flags.filter((f) => f.status === "verified_threat" && f.releaseId === latestReleaseId).reduce((sum, f) => sum + 50 * f.reviewerWeight, 0);
}
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
function securityTrustIndex(input) {
  return clamp(
    sourceBaseline(input) + vtModifier(input.latestVtMaliciousCount) - flagPenalty(input.flags, input.latestReleaseId),
    0,
    100
  );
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
    latestReleaseId: latest?.id ?? null,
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
  const [project] = await db2.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project) return null;
  const [releaseRows, reviewRows, flagRows] = await Promise.all([
    db2.select({
      id: projectReleases.id,
      releasedAt: projectReleases.releasedAt,
      isLatest: projectReleases.isLatest,
      vtMaliciousCount: projectReleases.vtMaliciousCount
    }).from(projectReleases).where(eq(projectReleases.projectId, projectId)),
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
      accountCreatedAt: sql3`COALESCE(${users.oauthAccountCreatedAt}, ${users.createdAt})`.mapWith(
        (v) => new Date(v)
      )
    }).from(reviews).innerJoin(users, eq(users.id, reviews.userId)).where(eq(reviews.projectId, projectId)),
    db2.select({
      releaseId: securityReports.releaseId,
      status: securityReports.status,
      reviewerWeight: securityReports.reviewerWeight
    }).from(securityReports).where(eq(securityReports.projectId, projectId))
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
  await db2.insert(projectScoreSummaries).values({ projectId, ...values }).onConflictDoUpdate({ target: projectScoreSummaries.projectId, set: values });
  return summary;
}

// src/worker/jobs/syncRepoTelemetry.ts
import { and as and2, desc, eq as eq3, isNotNull } from "drizzle-orm";
import { z as z3 } from "zod";

// src/lib/validation/schemas.ts
import { z as z2 } from "zod";
function isAllowlistedHttpsUrl(value, hosts) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === "https:" && url.username === "" && url.password === "" && url.port === "" && hosts.includes(url.hostname);
}
var allowlistedUrl = (hosts, label) => z2.string().trim().max(500).refine((v) => isAllowlistedHttpsUrl(v, hosts), {
  message: `${label} must be an https URL on ${hosts.join(", ")}`
});
var repoUrlSchema = z2.string().trim().max(500).refine(
  (v) => isAllowlistedHttpsUrl(v, REPO_HOSTS) && new URL(v).pathname.split("/").filter(Boolean).length >= 2,
  { message: `repo_url must be an https owner/repository URL on ${REPO_HOSTS.join(", ")}` }
);
var evidenceUrlSchema = allowlistedUrl(EVIDENCE_HOSTS, "evidence_url");
var slugSchema = z2.string().min(2).max(140).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "slug must be lowercase kebab-case");
var sha256Schema = z2.string().trim().toLowerCase().regex(/^[a-f0-9]{64}$/, "sha256 must be 64 hex characters");
var ratingSchema = z2.number().min(1).max(5).refine((v) => Number.isInteger(v * 2), { message: "ratings use 0.5 steps" });
var projectTypeSchema = z2.enum(PROJECT_TYPES);
var targetOsSchema = z2.enum(TARGET_OS);
var cpuArchSchema = z2.enum(CPU_ARCH);
var createProjectSchema = z2.strictObject({
  gameId: z2.uuid(),
  parentProjectId: z2.uuid().optional(),
  slug: slugSchema,
  name: z2.string().trim().min(2).max(200),
  summary: z2.string().trim().min(10).max(280),
  type: projectTypeSchema,
  repoUrl: repoUrlSchema.optional(),
  isOpenSource: z2.boolean().default(false),
  isAssetFree: z2.boolean().default(true),
  aiAssistedTag: z2.boolean().default(false)
});
var createReleaseSchema = z2.strictObject({
  projectId: z2.uuid(),
  versionTag: z2.string().trim().min(1).max(64).regex(/^[A-Za-z0-9._+-]+$/, "version tag may only contain letters, digits, . _ + -"),
  sha256Hash: sha256Schema.optional()
});
var createReviewSchema = z2.strictObject({
  releaseId: z2.uuid(),
  os: targetOsSchema,
  arch: cpuArchSchema.default("x86_64"),
  hardwareNotes: z2.string().trim().max(160).optional(),
  performanceScore: ratingSchema,
  originalityScore: ratingSchema,
  completenessScore: ratingSchema,
  setupEaseScore: ratingSchema,
  tags: z2.array(z2.enum(REVIEW_TAGS)).max(3).default([]).refine((t) => new Set(t).size === t.length, { message: "tags must be unique" }),
  body: z2.string().trim().max(4e3).optional()
});
var createSecurityReportSchema = z2.strictObject({
  releaseId: z2.uuid(),
  behaviorCategory: z2.enum(SECURITY_BEHAVIORS),
  evidenceUrl: evidenceUrlSchema,
  description: z2.string().trim().min(20).max(4e3)
});
var linkForkParentSchema = z2.strictObject({
  projectId: z2.uuid(),
  parentProjectId: z2.uuid()
});
var csvEnum = (values) => z2.string().optional().transform((v) => v ? v.split(",").filter(Boolean) : []).pipe(z2.array(z2.enum(values)).max(values.length));
var projectSearchSchema = z2.object({
  q: z2.string().trim().max(100).optional().default(""),
  type: csvEnum(PROJECT_TYPES),
  os: csvEnum(TARGET_OS),
  hideLowOriginality: z2.enum(["true", "false", "1", "0"]).optional().transform((v) => v === "true" || v === "1"),
  limit: z2.coerce.number().int().min(1).max(50).default(24)
});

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

// src/lib/services/releases.ts
import { and, eq as eq2, inArray, ne } from "drizzle-orm";
async function publishRelease(db2, input) {
  return db2.transaction(async (tx) => {
    const [existing] = await tx.select({ id: projectReleases.id }).from(projectReleases).where(
      and(
        eq2(projectReleases.projectId, input.projectId),
        eq2(projectReleases.versionTag, input.versionTag)
      )
    ).limit(1);
    if (existing) return null;
    await tx.update(projectReleases).set({ isLatest: false }).where(and(eq2(projectReleases.projectId, input.projectId), eq2(projectReleases.isLatest, true)));
    const [release] = await tx.insert(projectReleases).values({
      projectId: input.projectId,
      versionTag: input.versionTag,
      sha256Hash: input.sha256Hash ?? null,
      isLatest: true,
      releasedAt: input.releasedAt ?? /* @__PURE__ */ new Date()
    }).returning();
    await tx.update(securityReports).set({ status: "resolved_in_newer_release" }).where(
      and(
        eq2(securityReports.projectId, input.projectId),
        ne(securityReports.releaseId, release.id),
        inArray(securityReports.status, ["pending_verification", "verified_threat"])
      )
    );
    return release;
  });
}

// src/worker/jobs/syncRepoTelemetry.ts
var TIMEOUT_MS = 1e4;
async function getJson(url, schema, headers) {
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "com-rev-cutie-worker", ...headers },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: "error"
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GET ${new URL(url).host} failed: ${res.status}`);
  return schema.parse(await res.json());
}
var isoDate = z3.string().transform((s) => new Date(s));
var releaseShape = z3.object({
  tag_name: z3.string().max(64),
  published_at: isoDate.nullable().optional()
});
async function fetchGitHub(ref) {
  const token = env().GITHUB_API_TOKEN;
  const headers = { "X-GitHub-Api-Version": "2022-11-28" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const base = `https://api.github.com/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
  const [repo, workflows, release] = await Promise.all([
    getJson(base, z3.object({ pushed_at: isoDate.nullable(), license: z3.object({}).loose().nullable() }), headers),
    getJson(`${base}/actions/workflows?per_page=1`, z3.object({ total_count: z3.number() }), headers),
    getJson(`${base}/releases/latest`, releaseShape, headers)
  ]);
  return {
    lastCommitAt: repo?.pushed_at ?? null,
    isOpenSource: repo ? repo.license !== null : null,
    hasCiBuilds: workflows ? workflows.total_count > 0 : null,
    latestRelease: release ? { tag: release.tag_name, publishedAt: release.published_at ?? /* @__PURE__ */ new Date() } : null
  };
}
async function fetchGitLab(ref) {
  const token = env().GITLAB_API_TOKEN;
  const headers = token ? { "PRIVATE-TOKEN": token } : {};
  const base = `https://gitlab.com/api/v4/projects/${encodeURIComponent(`${ref.owner}/${ref.repo}`)}`;
  const repo = await getJson(
    `${base}?license=true`,
    z3.object({
      last_activity_at: isoDate.nullable(),
      default_branch: z3.string().nullable().optional(),
      license: z3.object({}).loose().nullable().optional()
    }),
    headers
  );
  if (!repo) return { lastCommitAt: null, isOpenSource: null, hasCiBuilds: null, latestRelease: null };
  const [ciFile, releases] = await Promise.all([
    repo.default_branch ? getJson(
      `${base}/repository/files/${encodeURIComponent(".gitlab-ci.yml")}?ref=${encodeURIComponent(repo.default_branch)}`,
      z3.object({ file_name: z3.string() }),
      headers
    ) : null,
    getJson(
      `${base}/releases?per_page=1`,
      z3.array(z3.object({ tag_name: z3.string().max(64), released_at: isoDate.nullable().optional() })),
      headers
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
async function fetchCodeberg(ref) {
  const base = `https://codeberg.org/api/v1/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
  const [repo, release, woodpecker, forgejo] = await Promise.all([
    getJson(base, z3.object({ updated_at: isoDate.nullable() }), {}),
    getJson(`${base}/releases/latest`, releaseShape, {}),
    getJson(`${base}/contents/.woodpecker.yml`, z3.object({ name: z3.string() }), {}),
    getJson(`${base}/contents/.forgejo/workflows`, z3.array(z3.object({ name: z3.string() })), {})
  ]);
  return {
    lastCommitAt: repo?.updated_at ?? null,
    isOpenSource: null,
    hasCiBuilds: woodpecker !== null || (forgejo?.length ?? 0) > 0,
    latestRelease: release ? { tag: release.tag_name, publishedAt: release.published_at ?? /* @__PURE__ */ new Date() } : null
  };
}
var vtResponse = z3.object({
  data: z3.object({
    attributes: z3.object({
      last_analysis_stats: z3.record(z3.string(), z3.number())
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
  const [project] = await db2.select().from(projects).where(eq3(projects.id, projectId)).limit(1);
  if (!project) return { changed: false };
  let changed = false;
  const ref = project.repoUrl ? parseRepoUrl(project.repoUrl) : null;
  if (ref) {
    const fetcher = { "github.com": fetchGitHub, "gitlab.com": fetchGitLab, "codeberg.org": fetchCodeberg }[ref.host];
    const t = await fetcher(ref);
    const patch = {};
    if (t.lastCommitAt) patch.lastCommitAt = t.lastCommitAt;
    if (t.isOpenSource !== null && t.isOpenSource !== project.isOpenSource) patch.isOpenSource = t.isOpenSource;
    if (t.hasCiBuilds !== null && t.hasCiBuilds !== project.hasCiBuilds) patch.hasCiBuilds = t.hasCiBuilds;
    if (Object.keys(patch).length > 0) {
      await db2.update(projects).set(patch).where(eq3(projects.id, projectId));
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
    and2(
      eq3(projectReleases.projectId, projectId),
      eq3(projectReleases.isLatest, true),
      isNotNull(projectReleases.sha256Hash)
    )
  ).orderBy(desc(projectReleases.releasedAt)).limit(1);
  if (latest?.sha256Hash) {
    const vt = await lookupVirusTotal(latest.sha256Hash);
    if (vt && vt.malicious !== latest.vtMaliciousCount) {
      await db2.update(projectReleases).set({ vtMaliciousCount: vt.malicious, vtTotalEngines: vt.total }).where(eq3(projectReleases.id, latest.id));
      changed = true;
    }
  }
  return { changed };
}

// src/worker/index.ts
var SWEEP_EVERY_MS = 6 * 60 * 60 * 1e3;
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
      if (job.data.sweep) {
        const rows = await db().select({ id: projects.id }).from(projects).where(isNotNull2(projects.repoUrl));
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
