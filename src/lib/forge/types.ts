import { z } from "zod";
import type { RepoHost } from "@/lib/repoUrl";

export interface RepoTelemetry {
  lastCommitAt: Date | null;
  isOpenSource: boolean | null;
  hasCiBuilds: boolean | null;
  latestRelease: { tag: string; publishedAt: Date } | null;
}

export interface RepoReleaseAsset {
  name: string;
  /** Lowercase hex SHA-256 published by the forge (GitHub asset digests only). */
  sha256: string | null;
}

export interface RepoReleasePreview {
  tag: string;
  publishedAt: string | null;
  assets: RepoReleaseAsset[];
}

/** Everything the submission form can prefill from a repository. All strings are untrusted. */
export interface RepoPreview {
  host: RepoHost;
  owner: string;
  repo: string;
  canonicalUrl: string;
  name: string;
  description: string | null;
  topics: string[];
  license: string | null;
  isOpenSource: boolean | null;
  isFork: boolean;
  parentUrl: string | null;
  archived: boolean;
  defaultBranch: string | null;
  releases: RepoReleasePreview[];
  /** First ~8 KB of the README, for pattern matching only. Never render it. */
  readme: string | null;
}

export const README_MAX_BYTES = 8 * 1024;
export const RELEASES_PREVIEWED = 10;

export const isoDate = z.string().transform((s) => new Date(s));
export const clippedText = (max: number) =>
  z
    .string()
    .nullable()
    .optional()
    .transform((s) => (s ? s.trim().slice(0, max) || null : null));
export const topicList = z
  .array(z.string())
  .nullable()
  .optional()
  .transform((t) => (t ?? []).slice(0, 30).map((s) => s.slice(0, 50).toLowerCase()));
export const tagName = z.string().max(64);

/** `sha256:<hex>` digest to bare lowercase hex, or null. */
export function digestToSha256(digest: string | null | undefined): string | null {
  const m = digest?.match(/^sha256:([a-fA-F0-9]{64})$/);
  return m ? m[1]!.toLowerCase() : null;
}
