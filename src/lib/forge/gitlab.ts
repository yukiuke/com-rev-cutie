import { z } from "zod";
import { env } from "@/lib/env";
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

function headers(): Record<string, string> {
  const token = env().GITLAB_API_TOKEN;
  return token ? { "PRIVATE-TOKEN": token } : {};
}

const base = (ref: RepoRef) => `https://gitlab.com/api/v4/projects/${encodeURIComponent(`${ref.owner}/${ref.repo}`)}`;

export async function fetchGitLabTelemetry(ref: RepoRef): Promise<RepoTelemetry> {
  const h = headers();
  const repo = await getJson(
    `${base(ref)}?license=true`,
    z.object({
      last_activity_at: isoDate.nullable(),
      default_branch: z.string().nullable().optional(),
      license: z.object({}).loose().nullable().optional(),
    }),
    h,
  );
  if (!repo) return { lastCommitAt: null, isOpenSource: null, hasCiBuilds: null, latestRelease: null };

  const [ciFile, releases] = await Promise.all([
    repo.default_branch
      ? getJson(
          `${base(ref)}/repository/files/${encodeURIComponent(".gitlab-ci.yml")}?ref=${encodeURIComponent(repo.default_branch)}`,
          z.object({ file_name: z.string() }),
          h,
        )
      : null,
    getJson(
      `${base(ref)}/releases?per_page=1`,
      z.array(z.object({ tag_name: tagName, released_at: isoDate.nullable().optional() })),
      h,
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

const projectShape = z.object({
  name: z.string().max(255),
  path: z.string().max(255),
  description: clippedText(1000),
  topics: topicList,
  license: z.object({ key: z.string().nullable().optional(), name: z.string().nullable().optional() }).nullable().optional(),
  forked_from_project: z.object({ web_url: z.string() }).nullable().optional(),
  archived: z.boolean().optional().default(false),
  default_branch: z.string().max(255).nullable().optional(),
});

const releasesShape = z.array(
  z.object({
    tag_name: tagName,
    released_at: z.string().nullable().optional(),
    assets: z
      .object({ links: z.array(z.object({ name: z.string().max(255) })).optional().default([]) })
      .optional(),
  }),
);

export async function fetchGitLabPreview(ref: RepoRef): Promise<RepoPreview | null> {
  const h = headers();
  const repo = await getJson(`${base(ref)}?license=true`, projectShape, h);
  if (!repo) return null;
  const [releases, readme] = await Promise.all([
    getJson(`${base(ref)}/releases?per_page=${RELEASES_PREVIEWED}`, releasesShape, h).catch(() => null),
    repo.default_branch
      ? getTextExcerpt(
          `${base(ref)}/repository/files/${encodeURIComponent("README.md")}/raw?ref=${encodeURIComponent(repo.default_branch)}`,
          h,
          README_MAX_BYTES,
        ).catch(() => null)
      : null,
  ]);
  return {
    host: ref.host,
    owner: ref.owner,
    repo: ref.repo,
    canonicalUrl: canonicalRepoUrl(ref),
    name: repo.name,
    description: repo.description,
    topics: repo.topics,
    license: repo.license?.name ?? repo.license?.key ?? null,
    isOpenSource: repo.license != null,
    isFork: !!repo.forked_from_project,
    parentUrl: repo.forked_from_project ? canonicalizeRepoUrl(repo.forked_from_project.web_url) : null,
    archived: repo.archived,
    defaultBranch: repo.default_branch ?? null,
    releases: (releases ?? []).map((r) => ({
      tag: r.tag_name,
      publishedAt: r.released_at ?? null,
      assets: (r.assets?.links ?? []).slice(0, 20).map((a) => ({ name: a.name, sha256: null })),
    })),
    readme,
  };
}
