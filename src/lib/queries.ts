import { and, desc, eq, gte, inArray, sql, type SQL } from "drizzle-orm";
import {
  games,
  projectReleases,
  projects,
  projectScoreSummaries,
  reviews,
  users,
  type OsBreakdown,
  type ProjectType,
  type TargetOs,
  type VerificationTier,
} from "@db/schema";
import { db } from "@/lib/db";
import { LOW_ORIGINALITY_THRESHOLD } from "@/lib/scoring/bayesian";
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
  aiAssisted: boolean;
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
}

const cardColumns = {
  id: projects.id,
  slug: projects.slug,
  name: projects.name,
  summary: projects.summary,
  type: projects.type,
  gameTitle: games.title,
  gamePlatform: games.originalPlatform,
  aiAssisted: projects.aiAssistedTag,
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
  const filters: SQL[] = [];
  const q = input.q.trim();
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    filters.push(
      sql`(${projects.name} ILIKE ${like} OR ${games.title} ILIKE ${like}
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
    filters.push(gte(projectScoreSummaries.weightedOriginality, LOW_ORIGINALITY_THRESHOLD));
  }

  const order = q
    ? [
        desc(sql`GREATEST(word_similarity(${q}, ${projects.name}), word_similarity(${q}, ${games.title}))`),
        desc(projectScoreSummaries.compositeSignalScore),
      ]
    : [desc(projectScoreSummaries.compositeSignalScore)];

  return db()
    .select(cardColumns)
    .from(projects)
    .innerJoin(games, eq(games.id, projects.gameId))
    .leftJoin(projectScoreSummaries, eq(projectScoreSummaries.projectId, projects.id))
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(...order)
    .limit(input.limit);
}

export interface EcosystemPulse {
  projects: number;
  reviews: number;
  verifiedDevelopers: number;
  avgTrustIndex: number;
  reviewsThisWeek: number;
  forks: number;
}

export async function getEcosystemPulse(): Promise<EcosystemPulse> {
  const [row] = await db().execute<{
    projects: number;
    reviews: number;
    verified_developers: number;
    avg_trust_index: number | null;
    reviews_this_week: number;
    forks: number;
  }>(sql`
    SELECT
      (SELECT COUNT(*)::int FROM ${projects}) AS projects,
      (SELECT COUNT(*)::int FROM ${reviews}) AS reviews,
      (SELECT COUNT(*)::int FROM ${users} WHERE ${users.tier} IN ('tier_2_developer', 'tier_3_maintainer')) AS verified_developers,
      (SELECT AVG(${projectScoreSummaries.securityTrustIndex})::float FROM ${projectScoreSummaries}) AS avg_trust_index,
      (SELECT COUNT(*)::int FROM ${reviews} WHERE ${reviews.createdAt} > NOW() - INTERVAL '7 days') AS reviews_this_week,
      (SELECT COUNT(*)::int FROM ${projects} WHERE ${projects.parentProjectId} IS NOT NULL) AS forks
  `);
  return {
    projects: row?.projects ?? 0,
    reviews: row?.reviews ?? 0,
    verifiedDevelopers: row?.verified_developers ?? 0,
    avgTrustIndex: Math.round(row?.avg_trust_index ?? 0),
    reviewsThisWeek: row?.reviews_this_week ?? 0,
    forks: row?.forks ?? 0,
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
    SELECT p.id, p.slug, p.name, p.type, p.parent_project_id, p.ai_assisted_tag,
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
}

export async function getProjectDetail(slug: string) {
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

  const [releaseRows, reviewRows, lineage] = await Promise.all([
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
      })
      .from(reviews)
      .innerJoin(users, eq(users.id, reviews.userId))
      .innerJoin(projectReleases, eq(projectReleases.id, reviews.releaseId))
      .where(eq(reviews.projectId, project.id))
      .orderBy(desc(reviews.helpfulUpvotes), desc(reviews.createdAt))
      .limit(200),
    getLineage(project.id),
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
  }));

  return { project, releases, reviews: reviewList, lineage };
}

export type ProjectDetail = NonNullable<Awaited<ReturnType<typeof getProjectDetail>>>;

export async function listProjectOptions() {
  return db()
    .select({ id: projects.id, name: projects.name, slug: projects.slug })
    .from(projects)
    .orderBy(projects.name);
}
