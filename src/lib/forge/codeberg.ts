import { z } from "zod";
import { canonicalizeRepoUrl, canonicalRepoUrl, type RepoRef } from "@/lib/repoUrl";
import { getJson, getTextExcerpt } from "./client";
import {
  clippedText,
  isoDate,
  README_MAX_BYTES,
  RELEASES_PREVIEWED,
  type RepoPreview,
  type RepoTelemetry,
  tagName,
  topicList,
} from "./types";

const base = (ref: RepoRef) =>
  `https://codeberg.org/api/v1/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;

const releaseShape = z.object({
  tag_name: tagName,
  published_at: isoDate.nullable().optional(),
});

export async function fetchCodebergTelemetry(ref: RepoRef): Promise<RepoTelemetry> {
  const [repo, release, woodpecker, forgejo] = await Promise.all([
    getJson(base(ref), z.object({ updated_at: isoDate.nullable() }), {}),
    getJson(`${base(ref)}/releases/latest`, releaseShape, {}),
    getJson(`${base(ref)}/contents/.woodpecker.yml`, z.object({ name: z.string() }), {}),
    getJson(`${base(ref)}/contents/.forgejo/workflows`, z.array(z.object({ name: z.string() })), {}),
  ]);
  return {
    lastCommitAt: repo?.updated_at ?? null,
    isOpenSource: null,
    hasCiBuilds: woodpecker !== null || (forgejo?.length ?? 0) > 0,
    latestRelease: release ? { tag: release.tag_name, publishedAt: release.published_at ?? new Date() } : null,
  };
}

const repoShape = z.object({
  name: z.string().max(255),
  description: clippedText(1000),
  topics: topicList,
  licenses: z.array(z.string()).nullable().optional(),
  fork: z.boolean().optional().default(false),
  parent: z.object({ html_url: z.string() }).nullable().optional(),
  archived: z.boolean().optional().default(false),
  default_branch: z.string().max(255).nullable().optional(),
});

const releasesShape = z.array(
  z.object({
    tag_name: tagName,
    published_at: z.string().nullable().optional(),
    draft: z.boolean().optional(),
    assets: z.array(z.object({ name: z.string().max(255) })).optional().default([]),
  }),
);

export async function fetchCodebergPreview(ref: RepoRef): Promise<RepoPreview | null> {
  const repo = await getJson(base(ref), repoShape, {});
  if (!repo) return null;
  const [releases, readme] = await Promise.all([
    getJson(`${base(ref)}/releases?limit=${RELEASES_PREVIEWED}`, releasesShape, {}).catch(() => null),
    getTextExcerpt(`${base(ref)}/raw/README.md`, {}, README_MAX_BYTES).catch(() => null),
  ]);
  const licenses = repo.licenses ?? [];
  return {
    host: ref.host,
    owner: ref.owner,
    repo: ref.repo,
    canonicalUrl: canonicalRepoUrl(ref),
    name: repo.name,
    description: repo.description,
    topics: repo.topics,
    license: licenses[0]?.slice(0, 64) ?? null,
    // Older Forgejo builds omit `licenses`, so absence means "unknown", not "closed".
    isOpenSource: repo.licenses ? licenses.length > 0 : null,
    isFork: repo.fork,
    parentUrl: repo.parent ? canonicalizeRepoUrl(repo.parent.html_url) : null,
    archived: repo.archived,
    defaultBranch: repo.default_branch ?? null,
    releases: (releases ?? [])
      .filter((r) => !r.draft)
      .map((r) => ({
        tag: r.tag_name,
        publishedAt: r.published_at ?? null,
        assets: r.assets.slice(0, 20).map((a) => ({ name: a.name, sha256: null })),
      })),
    readme,
  };
}
