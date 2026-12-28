import { and, desc, eq, gte, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import {
  games,
  projectReleases,
  projects,
  projectScoreHistory,
  projectScoreSummaries,
  projectType,
  reviewHelpfulVotes,
  reviews,
  users,
  verificationTier,
  type AiAssistedSource,
  type OsBreakdown,
  type ProjectType,
  type TargetOs,
  type VerificationTier,
} from "@db/schema";
import { db } from "@/lib/db";
import { LOW_ORIGINALITY_THRESHOLD } from "@/lib/scoring/bayesian";
import { dailyWindow, fillDailySeries, todayUtc, type DayPoint } from "@/lib/scoring/history";
import { vtVerdict, type VtVerdict } from "@/lib/scoring/securityIndex";
import type { ProjectSearchInput } from "@/lib/validation/schemas";

export interface ProjectCard {
  id: string;
  slug: string;
  name: string;
  summary: string;
  type: ProjectType;
  gameTitle: string;
  gamePlatform: string;
  /** Targeted region / revision, when the project declares one. */
  gameVersion: string | null;
  aiAssisted: boolean;
  aiAssistedSource: AiAssistedSource | null;
  isFork: boolean;
  totalReviews: number;
  performance: number;
  originality: number;
  completeness: number;
  setupEase: number;
  sti: number;
  signal: number;
  sentiment: string;
  topTags: string[];
  osBreakdown: OsBreakdown;
  /** Composite signal per UTC day, oldest first, ending today; `null` before the first snapshot. */
  history: (number | null)[];
}

export const CARD_HISTORY_DAYS = 30;

/** Visible reviews: not staff-removed and not withdrawn by the author. */
export const reviewIsPublic = and(isNull(reviews.removedAt), isNull(reviews.withdrawnAt));

/**
 * Lower bound for a history window starting at `start`: the last snapshot on or before `start`
 * (so carry-forward has a starting value), or `start` itself when none exists.
 */
const historyFloor = (projectId: SQL | string, start: string) => sql`(
  SELECT COALESCE(MAX(x.day), ${start}::date) FROM ${projectScoreHistory} x
  WHERE x.project_id = ${projectId} AND x.day <= ${start}::date
)`;

const parseJson = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;

const cardColumns = {
  id: projects.id,
  slug: projects.slug,
  name: projects.name,
  summary: projects.summary,
  type: projects.type,
  gameTitle: games.title,
  gamePlatform: games.originalPlatform,
  gameVersion: projects.gameVersion,
  aiAssisted: projects.aiAssistedTag,
  aiAssistedSource: projects.aiAssistedSource,
  isFork: sql<boolean>`${projects.parentProjectId} IS NOT NULL`,
  totalReviews: sql<number>`COALESCE(${projectScoreSummaries.totalReviews}, 0)`.mapWith(Number),
  performance: sql<number>`COALESCE(${projectScoreSummaries.weightedPerformance}, 3.2)`.mapWith(Number),
  originality: sql<number>`COALESCE(${projectScoreSummaries.weightedOriginality}, 3.2)`.mapWith(Number),
  completeness: sql<number>`COALESCE(${projectScoreSummaries.weightedCompleteness}, 3.2)`.mapWith(Number),
  setupEase: sql<number>`COALESCE(${projectScoreSummaries.weightedSetupEase}, 3.2)`.mapWith(Number),
  sti: sql<number>`COALESCE(${projectScoreSummaries.securityTrustIndex}, 50)`.mapWith(Number),
  signal: sql<number>`COALESCE(${projectScoreSummaries.compositeSignalScore}, 0)`.mapWith(Number),
  sentiment: sql<string>`COALESCE(${projectScoreSummaries.sentimentBadge}, 'Unrated')`,
  topTags: sql<string[]>`COALESCE(${projectScoreSummaries.topTags}, '{}')`,
  osBreakdown: sql<OsBreakdown>`COALESCE(${projectScoreSummaries.osBreakdown}, '{}'::jsonb)`,
};

/** Lower than pg_trgm's 0.6 default so short typos ("smsh", "strikr") still match. */
const FUZZY_THRESHOLD = 0.35;

export async function searchProjects(input: ProjectSearchInput): Promise<ProjectCard[]> {
  const today = todayUtc();
  const start = dailyWindow(CARD_HISTORY_DAYS, today)[0]!;
  const filters: SQL[] = [];
  const q = input.q.trim();
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    filters.push(
      sql`(${projects.name} ILIKE ${like} OR ${games.title} ILIKE ${like}
        OR ${projects.gameVersion} ILIKE ${like}
        OR word_similarity(${q}, ${projects.name}) >= ${FUZZY_THRESHOLD}
        OR word_similarity(${q}, ${games.title}) >= ${FUZZY_THRESHOLD})`,
    );
  }
  if (input.type.length > 0) filters.push(inArray(projects.type, input.type as ProjectType[]));
  if (input.os.length > 0) {
    const osList = sql.join(
      input.os.map((o) => sql`${o}`),
      sql`, `,
    );
    filters.push(sql`${projectScoreSummaries.osBreakdown} ?| ARRAY[${osList}]::text[]`);
  }
  if (input.hideLowOriginality) {
    filters.push(
      or(
        isNull(projects.parentProjectId),
        gte(sql`COALESCE(${projectScoreSummaries.weightedOriginality}, 3.2)`, LOW_ORIGINALITY_THRESHOLD),
      )!,
    );
  }

  const order = q
    ? [
        desc(sql`GREATEST(word_similarity(${q}, ${projects.name}), word_similarity(${q}, ${games.title}))`),
        desc(projectScoreSummaries.compositeSignalScore),
      ]
    : [desc(projectScoreSummaries.compositeSignalScore)];

  const rows = await db()
    .select({
      ...cardColumns,
      historyPoints: sql<DayPoint[]>`COALESCE((
        SELECT json_agg(json_build_object('day', h.day, 'value', h.composite_signal_score::float) ORDER BY h.day)
        FROM ${projectScoreHistory} h
        WHERE h.project_id = ${projects.id}
          AND h.day <= ${today}::date
          AND h.day >= ${historyFloor(sql`${projects.id}`, start)}
      ), '[]'::json)`.mapWith((v) => parseJson<DayPoint[]>(v)),
    })
    .from(projects)
    .innerJoin(games, eq(games.id, projects.gameId))
    .leftJoin(projectScoreSummaries, eq(projectScoreSummaries.projectId, projects.id))
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(...order)
    .limit(input.limit);

  return rows.map(({ historyPoints, ...card }) => ({
    ...card,
    history: fillDailySeries(historyPoints, CARD_HISTORY_DAYS, today),
  }));
}

export interface ScoreHistory {
  /** UTC days, oldest first, ending today. */
  days: string[];
  signal: (number | null)[];
  sti: (number | null)[];
}

export const DETAIL_HISTORY_DAYS = 365;

export async function getScoreHistory(projectId: string, days = DETAIL_HISTORY_DAYS): Promise<ScoreHistory> {
  const today = todayUtc();
  const window = dailyWindow(days, today);
  const rows = await db()
    .select({
      day: projectScoreHistory.day,
      signal: projectScoreHistory.compositeSignalScore,
      sti: projectScoreHistory.securityTrustIndex,
    })
    .from(projectScoreHistory)
    .where(
      and(
        eq(projectScoreHistory.projectId, projectId),
        lte(projectScoreHistory.day, today),
        gte(projectScoreHistory.day, historyFloor(projectId, window[0]!)),
      ),
    )
    .orderBy(projectScoreHistory.day);
  return {
    days: window,
    signal: fillDailySeries(rows.map((r) => ({ day: r.day, value: r.signal })), days, today),
    sti: fillDailySeries(rows.map((r) => ({ day: r.day, value: r.sti })), days, today),
  };
}

export interface EcosystemPulse {
  projects: number;
  reviews: number;
  verifiedDevelopers: number;
  avgTrustIndex: number;
  reviewsThisWeek: number;
  forks: number;
  /** Project counts per Security Trust Index decile: [0-10), [10-20), ..., [90-100]. */
  trustHistogram: number[];
  /** Reviews per UTC day, oldest first, ending today. */
  reviewsDaily: number[];
  tierCounts: Record<VerificationTier, number>;
  typeCounts: Record<ProjectType, { total: number; forks: number }>;
}

export const TRUST_BUCKETS = 10;
export const REVIEW_SPARK_DAYS = 30;

async function getPulseDistributions() {
  const [histogram, daily, tiers, types] = await Promise.all([
    db().execute<{ bucket: number; n: number }>(sql`
      SELECT LEAST(width_bucket(${projectScoreSummaries.securityTrustIndex}, 0, 100, ${TRUST_BUCKETS}), ${TRUST_BUCKETS})::int AS bucket,
             COUNT(*)::int AS n
      FROM ${projectScoreSummaries}
      GROUP BY 1
    `),
    db().execute<{ n: number }>(sql`
      SELECT COUNT(r.id)::int AS n
      FROM generate_series(
        date_trunc('day', NOW() AT TIME ZONE 'UTC') - make_interval(days => ${REVIEW_SPARK_DAYS - 1}),
        date_trunc('day', NOW() AT TIME ZONE 'UTC'),
        INTERVAL '1 day'
      ) AS d(day)
      LEFT JOIN ${reviews} r
        ON r.created_at >= d.day AT TIME ZONE 'UTC'
       AND r.created_at < (d.day + INTERVAL '1 day') AT TIME ZONE 'UTC'
       AND r.removed_at IS NULL
       AND r.withdrawn_at IS NULL
      GROUP BY d.day
      ORDER BY d.day
    `),
    db()
      .select({ tier: users.tier, n: sql<number>`COUNT(*)::int` })
      .from(users)
      .groupBy(users.tier),
    db()
      .select({
        type: projects.type,
        total: sql<number>`COUNT(*)::int`,
        forks: sql<number>`(COUNT(*) FILTER (WHERE ${projects.parentProjectId} IS NOT NULL))::int`,
      })
      .from(projects)
      .groupBy(projects.type),
  ]);

  const trustHistogram = Array.from({ length: TRUST_BUCKETS }, () => 0);
  for (const { bucket, n } of histogram) {
    const i = Math.min(TRUST_BUCKETS, Math.max(1, bucket)) - 1;
    trustHistogram[i] = (trustHistogram[i] ?? 0) + n;
  }
  const tierCounts = Object.fromEntries(verificationTier.enumValues.map((t) => [t, 0])) as Record<
    VerificationTier,
    number
  >;
  for (const { tier, n } of tiers) tierCounts[tier] = n;
  const typeCounts = Object.fromEntries(
    projectType.enumValues.map((t) => [t, { total: 0, forks: 0 }]),
  ) as EcosystemPulse["typeCounts"];
  for (const { type, total, forks } of types) typeCounts[type] = { total, forks };

  return { trustHistogram, reviewsDaily: daily.map((r) => r.n), tierCounts, typeCounts };
}

export async function getEcosystemPulse(): Promise<EcosystemPulse> {
  const [[row], distributions] = await Promise.all([
    db().execute<{
    projects: number;
    reviews: number;
    verified_developers: number;
    avg_trust_index: number | null;
    reviews_this_week: number;
    forks: number;
  }>(sql`
    SELECT
      (SELECT COUNT(*)::int FROM ${projects}) AS projects,
      (SELECT COUNT(*)::int FROM ${reviews} WHERE ${reviews.removedAt} IS NULL AND ${reviews.withdrawnAt} IS NULL) AS reviews,
      (SELECT COUNT(*)::int FROM ${users} WHERE ${users.tier} IN ('tier_2_developer', 'tier_3_maintainer')) AS verified_developers,
      (SELECT AVG(${projectScoreSummaries.securityTrustIndex})::float FROM ${projectScoreSummaries}) AS avg_trust_index,
      (SELECT COUNT(*)::int FROM ${reviews} WHERE ${reviews.createdAt} > NOW() - INTERVAL '7 days' AND ${reviews.removedAt} IS NULL AND ${reviews.withdrawnAt} IS NULL) AS reviews_this_week,
      (SELECT COUNT(*)::int FROM ${projects} WHERE ${projects.parentProjectId} IS NOT NULL) AS forks
  `),
    getPulseDistributions(),
  ]);
  return {
    projects: row?.projects ?? 0,
    reviews: row?.reviews ?? 0,
    verifiedDevelopers: row?.verified_developers ?? 0,
    avgTrustIndex: Math.round(row?.avg_trust_index ?? 0),
    reviewsThisWeek: row?.reviews_this_week ?? 0,
    forks: row?.forks ?? 0,
    ...distributions,
  };
}

export interface LineageNode {
  id: string;
  slug: string;
  name: string;
  type: ProjectType;
  parentId: string | null;
  signal: number;
  originality: number;
  aiAssisted: boolean;
  aiAssistedSource: AiAssistedSource | null;
}

/** Full lineage tree containing `projectId`: walk to the root, then collect all descendants. */
export async function getLineage(projectId: string): Promise<LineageNode[]> {
  const rows = await db().execute<{
    id: string;
    slug: string;
    name: string;
    type: ProjectType;
    parent_project_id: string | null;
    signal: string | null;
    originality: string | null;
    ai_assisted_tag: boolean;
    ai_assisted_source: AiAssistedSource | null;
  }>(sql`
    WITH RECURSIVE up AS (
      SELECT id, parent_project_id, 0 AS depth FROM projects WHERE id = ${projectId}
      UNION ALL
      SELECT p.id, p.parent_project_id, up.depth + 1 FROM projects p
      JOIN up ON p.id = up.parent_project_id
      WHERE up.depth < 32
    ),
    root AS (SELECT id FROM up ORDER BY depth DESC LIMIT 1),
    down AS (
      SELECT p.id, 0 AS depth FROM projects p JOIN root ON p.id = root.id
      UNION ALL
      SELECT c.id, down.depth + 1 FROM projects c
      JOIN down ON c.parent_project_id = down.id
      WHERE down.depth < 32
    )
    SELECT p.id, p.slug, p.name, p.type, p.parent_project_id, p.ai_assisted_tag, p.ai_assisted_source,
           s.composite_signal_score AS signal, s.weighted_originality AS originality
    FROM down
    JOIN projects p ON p.id = down.id
    LEFT JOIN project_score_summaries s ON s.project_id = p.id
    ORDER BY down.depth, p.created_at
  `);
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    type: r.type,
    parentId: r.parent_project_id,
    signal: Number(r.signal ?? 0),
    originality: Number(r.originality ?? 3.2),
    aiAssisted: r.ai_assisted_tag,
    aiAssistedSource: r.ai_assisted_source,
  }));
}

/** Lineage trees with at least one fork, for the landing page. */
export async function getFeaturedLineage(): Promise<LineageNode[]> {
  const [root] = await db()
    .select({ id: projects.id })
    .from(projects)
    .where(sql`${projects.parentProjectId} IS NULL AND EXISTS (SELECT 1 FROM projects c WHERE c.parent_project_id = ${projects.id})`)
    .orderBy(desc(sql`(SELECT COUNT(*) FROM projects c WHERE c.parent_project_id = ${projects.id})`))
    .limit(1);
  return root ? getLineage(root.id) : [];
}

export interface ReleaseInfo {
  id: string;
  versionTag: string;
  isLatest: boolean;
  sha256Hash: string | null;
  vtMaliciousCount: number | null;
  vtTotalEngines: number | null;
  vtVerdict: VtVerdict;
  releasedAt: Date;
}

export interface ReviewInfo {
  id: string;
  releaseId: string;
  versionTag: string;
  os: TargetOs;
  arch: string;
  hardwareNotes: string | null;
  performanceScore: number;
  originalityScore: number;
  completenessScore: number;
  setupEaseScore: number;
  tags: string[];
  body: string | null;
  helpfulUpvotes: number;
  createdAt: Date;
  username: string;
  tier: VerificationTier;
  isMaintainer: boolean;
  votedByViewer: boolean;
  isOwn: boolean;
}

export async function getProjectDetail(slug: string, viewerId?: string) {
  const database = db();
  const [project] = await database
    .select({
      ...cardColumns,
      repoUrl: projects.repoUrl,
      isOpenSource: projects.isOpenSource,
      hasCiBuilds: projects.hasCiBuilds,
      isAssetFree: projects.isAssetFree,
      lastCommitAt: projects.lastCommitAt,
      parentProjectId: projects.parentProjectId,
      maintainerUserId: projects.maintainerUserId,
      maintainerUsername: users.username,
      gameReleaseYear: games.releaseYear,
    })
    .from(projects)
    .innerJoin(games, eq(games.id, projects.gameId))
    .leftJoin(projectScoreSummaries, eq(projectScoreSummaries.projectId, projects.id))
    .leftJoin(users, eq(users.id, projects.maintainerUserId))
    .where(eq(projects.slug, slug))
    .limit(1);
  if (!project) return null;

  const [releaseRows, reviewRows, lineage, history] = await Promise.all([
    database
      .select()
      .from(projectReleases)
      .where(eq(projectReleases.projectId, project.id))
      .orderBy(desc(projectReleases.releasedAt)),
    database
      .select({
        id: reviews.id,
        releaseId: reviews.releaseId,
        versionTag: projectReleases.versionTag,
        os: reviews.os,
        arch: reviews.arch,
        hardwareNotes: reviews.hardwareNotes,
        performanceScore: reviews.performanceScore,
        originalityScore: reviews.originalityScore,
        completenessScore: reviews.completenessScore,
        setupEaseScore: reviews.setupEaseScore,
        tags: reviews.tags,
        body: reviews.body,
        helpfulUpvotes: reviews.helpfulUpvotes,
        createdAt: reviews.createdAt,
        username: users.username,
        tier: users.tier,
        userId: reviews.userId,
        votedByViewer: viewerId
          ? sql<boolean>`exists (
              select 1 from ${reviewHelpfulVotes}
              where ${reviewHelpfulVotes.reviewId} = ${reviews.id}
                and ${reviewHelpfulVotes.userId} = ${viewerId}
            )`.mapWith(Boolean)
          : sql<boolean>`false`.mapWith(Boolean),
      })
      .from(reviews)
      .innerJoin(users, eq(users.id, reviews.userId))
      .innerJoin(projectReleases, eq(projectReleases.id, reviews.releaseId))
      .where(and(eq(reviews.projectId, project.id), reviewIsPublic))
      .orderBy(desc(reviews.helpfulUpvotes), desc(reviews.createdAt))
      .limit(200),
    getLineage(project.id),
    getScoreHistory(project.id),
  ]);

  const releases: ReleaseInfo[] = releaseRows.map((r) => ({
    id: r.id,
    versionTag: r.versionTag,
    isLatest: r.isLatest,
    sha256Hash: r.sha256Hash,
    vtMaliciousCount: r.vtMaliciousCount,
    vtTotalEngines: r.vtTotalEngines,
    vtVerdict: vtVerdict(r.vtMaliciousCount),
    releasedAt: r.releasedAt,
  }));

  const reviewList: ReviewInfo[] = reviewRows.map(({ userId, ...r }) => ({
    ...r,
    isMaintainer: userId === project.maintainerUserId,
    isOwn: !!viewerId && userId === viewerId,
  }));

  return { project, releases, reviews: reviewList, lineage, history };
}

export type ProjectDetail = NonNullable<Awaited<ReturnType<typeof getProjectDetail>>>;


export async function listProjectOptions() {
  return db()
    .select({ id: projects.id, name: projects.name, slug: projects.slug })
    .from(projects)
    .orderBy(projects.name);
}
