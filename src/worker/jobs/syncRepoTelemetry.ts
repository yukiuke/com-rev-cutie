import { and, desc, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { projectReleases, projects } from "@db/schema";
import type { Database } from "@/lib/db";
import { env } from "@/lib/env";
import { parseRepoUrl, type RepoRef } from "@/lib/repoUrl";
import { publishRelease, resolveThreatsAfterCleanScan } from "@/lib/services/releases";

const TIMEOUT_MS = 10_000;

interface RepoTelemetry {
  lastCommitAt: Date | null;
  isOpenSource: boolean | null;
  hasCiBuilds: boolean | null;
  latestRelease: { tag: string; publishedAt: Date } | null;
}

async function getJson<T>(url: string, schema: z.ZodType<T>, headers: Record<string, string>) {
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "com-rev-cutie-worker", ...headers },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: "error",
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GET ${new URL(url).host} failed: ${res.status}`);
  return schema.parse(await res.json());
}

const isoDate = z.string().transform((s) => new Date(s));
const releaseShape = z.object({
  tag_name: z.string().max(64),
  published_at: isoDate.nullable().optional(),
});

async function fetchGitHub(ref: RepoRef): Promise<RepoTelemetry> {
  const token = env().GITHUB_API_TOKEN;
  const headers: Record<string, string> = { "X-GitHub-Api-Version": "2022-11-28" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const base = `https://api.github.com/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;

  const [repo, workflows, release] = await Promise.all([
    getJson(base, z.object({ pushed_at: isoDate.nullable(), license: z.object({}).loose().nullable() }), headers),
    getJson(`${base}/actions/workflows?per_page=1`, z.object({ total_count: z.number() }), headers),
    getJson(`${base}/releases/latest`, releaseShape, headers),
  ]);
  return {
    lastCommitAt: repo?.pushed_at ?? null,
    isOpenSource: repo ? repo.license !== null : null,
    hasCiBuilds: workflows ? workflows.total_count > 0 : null,
    latestRelease: release
      ? { tag: release.tag_name, publishedAt: release.published_at ?? new Date() }
      : null,
  };
}

async function fetchGitLab(ref: RepoRef): Promise<RepoTelemetry> {
  const token = env().GITLAB_API_TOKEN;
  const headers: Record<string, string> = token ? { "PRIVATE-TOKEN": token } : {};
  const base = `https://gitlab.com/api/v4/projects/${encodeURIComponent(`${ref.owner}/${ref.repo}`)}`;

  const repo = await getJson(
    `${base}?license=true`,
    z.object({
      last_activity_at: isoDate.nullable(),
      default_branch: z.string().nullable().optional(),
      license: z.object({}).loose().nullable().optional(),
    }),
    headers,
  );
  if (!repo) return { lastCommitAt: null, isOpenSource: null, hasCiBuilds: null, latestRelease: null };

  const [ciFile, releases] = await Promise.all([
    repo.default_branch
      ? getJson(
          `${base}/repository/files/${encodeURIComponent(".gitlab-ci.yml")}?ref=${encodeURIComponent(repo.default_branch)}`,
          z.object({ file_name: z.string() }),
          headers,
        )
      : null,
    getJson(
      `${base}/releases?per_page=1`,
      z.array(z.object({ tag_name: z.string().max(64), released_at: isoDate.nullable().optional() })),
      headers,
    ),
  ]);
  const first = releases?.[0];
  return {
    lastCommitAt: repo.last_activity_at,
    isOpenSource: repo.license != null,
    hasCiBuilds: ciFile !== null,
    latestRelease: first ? { tag: first.tag_name, publishedAt: first.released_at ?? new Date() } : null,
  };
}

async function fetchCodeberg(ref: RepoRef): Promise<RepoTelemetry> {
  const base = `https://codeberg.org/api/v1/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
  const [repo, release, woodpecker, forgejo] = await Promise.all([
    getJson(base, z.object({ updated_at: isoDate.nullable() }), {}),
    getJson(`${base}/releases/latest`, releaseShape, {}),
    getJson(`${base}/contents/.woodpecker.yml`, z.object({ name: z.string() }), {}),
    getJson(`${base}/contents/.forgejo/workflows`, z.array(z.object({ name: z.string() })), {}),
  ]);
  return {
    lastCommitAt: repo?.updated_at ?? null,
    isOpenSource: null,
    hasCiBuilds: woodpecker !== null || (forgejo?.length ?? 0) > 0,
    latestRelease: release
      ? { tag: release.tag_name, publishedAt: release.published_at ?? new Date() }
      : null,
  };
}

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
    const fetcher = { "github.com": fetchGitHub, "gitlab.com": fetchGitLab, "codeberg.org": fetchCodeberg }[ref.host];
    const t = await fetcher(ref);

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
