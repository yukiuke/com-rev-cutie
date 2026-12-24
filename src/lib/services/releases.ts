import { and, eq, ne } from "drizzle-orm";
import { projectReleases, securityReports } from "@db/schema";
import type { Database } from "@/lib/db";

export interface PublishReleaseInput {
  projectId: string;
  versionTag: string;
  sha256Hash?: string | null;
  releasedAt?: Date;
}

/**
 * Inserts a new latest release and demotes previous releases. Security reports
 * are left untouched: verified threats keep counting until a moderator or a
 * clean scan of a newer release resolves them.
 * Returns null if the version tag already exists for the project.
 */
export async function publishRelease(db: Database, input: PublishReleaseInput) {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: projectReleases.id })
      .from(projectReleases)
      .where(
        and(
          eq(projectReleases.projectId, input.projectId),
          eq(projectReleases.versionTag, input.versionTag),
        ),
      )
      .limit(1);
    if (existing) return null;

    await tx
      .update(projectReleases)
      .set({ isLatest: false })
      .where(and(eq(projectReleases.projectId, input.projectId), eq(projectReleases.isLatest, true)));

    const [release] = await tx
      .insert(projectReleases)
      .values({
        projectId: input.projectId,
        versionTag: input.versionTag,
        sha256Hash: input.sha256Hash ?? null,
        isLatest: true,
        releasedAt: input.releasedAt ?? new Date(),
      })
      .returning();

    return release!;
  });
}

export const CLEAN_SCAN_NOTE = "Cleared by clean VirusTotal scan of a newer release";

/**
 * Resolves verified threats on releases other than `latestReleaseId` once that
 * release has scanned clean. Returns the number of reports resolved.
 */
export async function resolveThreatsAfterCleanScan(
  db: Database,
  projectId: string,
  latestReleaseId: string,
): Promise<number> {
  const rows = await db
    .update(securityReports)
    .set({ status: "resolved_in_newer_release", moderatedAt: new Date(), moderatorNote: CLEAN_SCAN_NOTE })
    .where(
      and(
        eq(securityReports.projectId, projectId),
        ne(securityReports.releaseId, latestReleaseId),
        eq(securityReports.status, "verified_threat"),
      ),
    )
    .returning({ id: securityReports.id });
  return rows.length;
}
