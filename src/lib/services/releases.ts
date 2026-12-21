import { and, eq, inArray, ne } from "drizzle-orm";
import { projectReleases, securityReports } from "@db/schema";
import type { Database } from "@/lib/db";

export interface PublishReleaseInput {
  projectId: string;
  versionTag: string;
  sha256Hash?: string | null;
  releasedAt?: Date;
}

/**
 * Inserts a new latest release, demotes previous releases, and moves open
 * security flags on older releases to `resolved_in_newer_release`.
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

    await tx
      .update(securityReports)
      .set({ status: "resolved_in_newer_release" })
      .where(
        and(
          eq(securityReports.projectId, input.projectId),
          ne(securityReports.releaseId, release!.id),
          inArray(securityReports.status, ["pending_verification", "verified_threat"]),
        ),
      );

    return release!;
  });
}
