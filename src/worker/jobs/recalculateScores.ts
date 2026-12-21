import { eq, sql } from "drizzle-orm";
import {
  projectReleases,
  projects,
  projectScoreSummaries,
  reviews,
  securityReports,
  users,
} from "@db/schema";
import type { Database } from "@/lib/db";
import { aggregateProject, type ProjectSummary } from "@/lib/scoring/aggregate";

export interface RecalculateProjectJob {
  projectId: string;
}

export async function recalculateProject(
  db: Database,
  projectId: string,
): Promise<ProjectSummary | null> {
  const [project] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project) return null;

  const [releaseRows, reviewRows, flagRows] = await Promise.all([
    db
      .select({
        id: projectReleases.id,
        releasedAt: projectReleases.releasedAt,
        isLatest: projectReleases.isLatest,
        vtMaliciousCount: projectReleases.vtMaliciousCount,
      })
      .from(projectReleases)
      .where(eq(projectReleases.projectId, projectId)),
    db
      .select({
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
        accountCreatedAt: sql<Date>`COALESCE(${users.oauthAccountCreatedAt}, ${users.createdAt})`.mapWith(
          (v: string | Date) => new Date(v),
        ),
      })
      .from(reviews)
      .innerJoin(users, eq(users.id, reviews.userId))
      .where(eq(reviews.projectId, projectId)),
    db
      .select({
        releaseId: securityReports.releaseId,
        status: securityReports.status,
        reviewerWeight: securityReports.reviewerWeight,
      })
      .from(securityReports)
      .where(eq(securityReports.projectId, projectId)),
  ]);

  const summary = aggregateProject({
    isOpenSource: project.isOpenSource,
    hasCiBuilds: project.hasCiBuilds,
    isAssetFree: project.isAssetFree,
    maintainerUserId: project.maintainerUserId,
    releases: releaseRows,
    reviews: reviewRows.map((r) => ({
      ...r,
      user: { tier: r.tier, accountCreatedAt: r.accountCreatedAt },
    })),
    flags: flagRows,
  });

  const values = { ...summary, updatedAt: new Date() };
  await db
    .insert(projectScoreSummaries)
    .values({ projectId, ...values })
    .onConflictDoUpdate({ target: projectScoreSummaries.projectId, set: values });

  return summary;
}
