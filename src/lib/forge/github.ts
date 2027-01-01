import { z } from "zod";
import { env } from "@/lib/env";
import { canonicalizeRepoUrl, canonicalRepoUrl, type RepoRef } from "@/lib/repoUrl";
import { getJson, getTextExcerpt } from "./client";
import {
  clippedText,
  digestToSha256,
  isoDate,
  README_MAX_BYTES,
  RELEASES_PREVIEWED,
  type RepoPreview,
  type RepoTelemetry,
  tagName,
  topicList,
} from "./types";

function headers(): Record<string, string> {
  const token = env().GITHUB_API_TOKEN;
  const h: Record<string, string> = { "X-GitHub-Api-Version": "2022-11-28" };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

const base = (ref: RepoRef) =>
  `https://api.github.com/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;

const releaseShape = z.object({
  tag_name: tagName,
  published_at: isoDate.nullable().optional(),
});

export async function fetchGitHubTelemetry(ref: RepoRef): Promise<RepoTelemetry> {
  const h = headers();
  const [repo, workflows, release] = await Promise.all([
    getJson(base(ref), z.object({ pushed_at: isoDate.nullable(), license: z.object({}).loose().nullable() }), h),
    getJson(`${base(ref)}/actions/workflows?per_page=1`, z.object({ total_count: z.number() }), h),
    getJson(`${base(ref)}/releases/latest`, releaseShape, h),
  ]);
  return {
    lastCommitAt: repo?.pushed_at ?? null,
    isOpenSource: repo ? repo.license !== null : null,
    hasCiBuilds: workflows ? workflows.total_count > 0 : null,
    latestRelease: release ? { tag: release.tag_name, publishedAt: release.published_at ?? new Date() } : null,
  };
}

const repoPreviewShape = z.object({
  name: z.string().max(200),
  description: clippedText(1000),
  topics: topicList,
  license: z.object({ spdx_id: z.string().nullable().optional(), name: z.string().nullable().optional() }).nullable(),
  fork: z.boolean(),
  parent: z.object({ html_url: z.string() }).nullable().optional(),
  archived: z.boolean().optional().default(false),
  default_branch: z.string().max(255).nullable().optional(),
});

const releasesShape = z.array(
  z.object({
    tag_name: tagName,
    published_at: z.string().nullable().optional(),
    draft: z.boolean().optional(),
    assets: z
      .array(z.object({ name: z.string().max(255), digest: z.string().nullable().optional() }))
      .optional()
      .default([]),
  }),
);

export async function fetchGitHubPreview(ref: RepoRef): Promise<RepoPreview | null> {
  const h = headers();
  const [repo, releases, readme] = await Promise.all([
    getJson(base(ref), repoPreviewShape, h),
    getJson(`${base(ref)}/releases?per_page=${RELEASES_PREVIEWED}`, releasesShape, h).catch(() => null),
    getTextExcerpt(`${base(ref)}/readme`, { ...h, Accept: "application/vnd.github.raw" }, README_MAX_BYTES).catch(
      () => null,
    ),
  ]);
  if (!repo) return null;
  const license = repo.license?.spdx_id && repo.license.spdx_id !== "NOASSERTION" ? repo.license.spdx_id : repo.license?.name ?? null;
  return {
    host: ref.host,
    owner: ref.owner,
    repo: ref.repo,
    canonicalUrl: canonicalRepoUrl(ref),
    name: repo.name,
    description: repo.description,
    topics: repo.topics,
    license,
    isOpenSource: repo.license !== null,
    isFork: repo.fork,
    parentUrl: repo.parent ? canonicalizeRepoUrl(repo.parent.html_url) : null,
    archived: repo.archived,
    defaultBranch: repo.default_branch ?? null,
    releases: (releases ?? [])
      .filter((r) => !r.draft)
      .map((r) => ({
        tag: r.tag_name,
        publishedAt: r.published_at ?? null,
        assets: r.assets.slice(0, 20).map((a) => ({ name: a.name, sha256: digestToSha256(a.digest) })),
      })),
    readme,
  };
}
