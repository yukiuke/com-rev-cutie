import { cachedJson } from "@/lib/cache";
import type { RepoHost, RepoRef } from "@/lib/repoUrl";
import { fetchCodebergPreview, fetchCodebergTelemetry } from "./codeberg";
import { fetchGitHubPreview, fetchGitHubTelemetry } from "./github";
import { fetchGitLabPreview, fetchGitLabTelemetry } from "./gitlab";
import type { RepoPreview, RepoTelemetry } from "./types";

export { getJson, UpstreamError } from "./client";
export type { RepoPreview, RepoReleaseAsset, RepoReleasePreview, RepoTelemetry } from "./types";

const TELEMETRY: Record<RepoHost, (ref: RepoRef) => Promise<RepoTelemetry>> = {
  "github.com": fetchGitHubTelemetry,
  "gitlab.com": fetchGitLabTelemetry,
  "codeberg.org": fetchCodebergTelemetry,
};

const PREVIEW: Record<RepoHost, (ref: RepoRef) => Promise<RepoPreview | null>> = {
  "github.com": fetchGitHubPreview,
  "gitlab.com": fetchGitLabPreview,
  "codeberg.org": fetchCodebergPreview,
};

export const fetchRepoTelemetry = (ref: RepoRef) => TELEMETRY[ref.host](ref);

export const PREVIEW_TTL_SECONDS = 600;

/** Repo metadata for the submission form, cached for 10 minutes. Null when the repo doesn't exist. */
export function fetchRepoPreview(ref: RepoRef): Promise<RepoPreview | null> {
  const key = `forge:preview:${ref.host}:${`${ref.owner}/${ref.repo}`.toLowerCase()}`;
  return cachedJson(key, PREVIEW_TTL_SECONDS, () => PREVIEW[ref.host](ref));
}
