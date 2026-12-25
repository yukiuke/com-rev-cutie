import { and, desc, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { projectReleases, projects } from "@db/schema";
import type { Database } from "@/lib/db";
import { env } from "@/lib/env";
import { fetchRepoTelemetry, getJson } from "@/lib/forge";
import { parseRepoUrl } from "@/lib/repoUrl";
import { publishRelease, resolveThreatsAfterCleanScan } from "@/lib/services/releases";

const vtResponse = z.object({
  data: z.object({
    attributes: z.object({
      last_analysis_stats: z.record(z.string(), z.number()),
    }),
  }),
});

export async function lookupVirusTotal(
  sha256: string,
): Promise<{ malicious: number; total: number } | null> {
  const key = env().VIRUSTOTAL_API_KEY;
  if (!key || !/^[a-f0-9]{64}$/.test(sha256)) return null;
  const body = await getJson(`https://www.virustotal.com/api/v3/files/${sha256}`, vtResponse, {
    "x-apikey": key,
  });
  if (!body) return null;
  const stats = body.data.attributes.last_analysis_stats;
  const total = Object.values(stats).reduce((a, b) => a + b, 0);
  return { malicious: stats.malicious ?? 0, total };
}

export interface SyncResult {
  changed: boolean;
}

export async function syncRepoTelemetry(db: Database, projectId: string): Promise<SyncResult> {
  const [project] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project) return { changed: false };

  let changed = false;
  const ref = project.repoUrl ? parseRepoUrl(project.repoUrl) : null;
  if (ref) {
    const t = await fetchRepoTelemetry(ref);

    const patch: Partial<typeof projects.$inferInsert> = {};
    if (t.lastCommitAt) patch.lastCommitAt = t.lastCommitAt;
    if (t.isOpenSource !== null && t.isOpenSource !== project.isOpenSource) patch.isOpenSource = t.isOpenSource;
    if (t.hasCiBuilds !== null && t.hasCiBuilds !== project.hasCiBuilds) patch.hasCiBuilds = t.hasCiBuilds;
    if (Object.keys(patch).length > 0) {
      await db.update(projects).set(patch).where(eq(projects.id, projectId));
      changed ||= patch.isOpenSource !== undefined || patch.hasCiBuilds !== undefined;
    }

    if (t.latestRelease) {
      const created = await publishRelease(db, {
        projectId,
        versionTag: t.latestRelease.tag,
        releasedAt: t.latestRelease.publishedAt,
      });
      changed ||= created !== null;
    }
  }

  const [latest] = await db
    .select()
    .from(projectReleases)
    .where(
      and(
        eq(projectReleases.projectId, projectId),
        eq(projectReleases.isLatest, true),
        isNotNull(projectReleases.sha256Hash),
      ),
    )
    .orderBy(desc(projectReleases.releasedAt))
    .limit(1);
  if (latest?.sha256Hash) {
    const vt = await lookupVirusTotal(latest.sha256Hash);
    if (vt && vt.malicious !== latest.vtMaliciousCount) {
      await db
        .update(projectReleases)
        .set({ vtMaliciousCount: vt.malicious, vtTotalEngines: vt.total })
        .where(eq(projectReleases.id, latest.id));
      changed = true;
    }
    if (vt?.malicious === 0 && (await resolveThreatsAfterCleanScan(db, projectId, latest.id)) > 0) {
      changed = true;
    }
  }

  return { changed };
}
