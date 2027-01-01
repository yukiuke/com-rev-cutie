import { REPO_HOSTS } from "@/lib/constants";
import { isAllowlistedHttpsUrl } from "@/lib/validation/schemas";

export type RepoHost = (typeof REPO_HOSTS)[number];

export interface RepoRef {
  host: RepoHost;
  /** Full namespace path (GitLab allows nested groups). */
  owner: string;
  repo: string;
}

const SEGMENT = /^[A-Za-z0-9._-]+$/;

export function parseRepoUrl(value: string): RepoRef | null {
  if (!isAllowlistedHttpsUrl(value, REPO_HOSTS)) return null;
  const url = new URL(value);
  const parts = url.pathname
    .replace(/\.git$/, "")
    .split("/")
    .filter(Boolean);
  if (parts.length < 2 || !parts.every((p) => SEGMENT.test(p) && p !== "." && p !== "..")) {
    return null;
  }
  const host = url.hostname as RepoHost;
  if (host === "gitlab.com") {
    const dash = parts.indexOf("-");
    const path = dash === -1 ? parts : parts.slice(0, dash);
    if (path.length < 2) return null;
    return { host, owner: path.slice(0, -1).join("/"), repo: path.at(-1)! };
  }
  return { host, owner: parts[0]!, repo: parts[1]! };
}

/** `https://host/owner/repo` with `.git`, sub-paths, query and fragment dropped. */
export function canonicalRepoUrl(ref: RepoRef): string {
  return `https://${ref.host}/${ref.owner}/${ref.repo}`;
}

/** Canonical form of a repo URL, or null if it isn't a valid allowlisted repo URL. */
export function canonicalizeRepoUrl(value: string): string | null {
  const ref = parseRepoUrl(value);
  return ref ? canonicalRepoUrl(ref) : null;
}

/** Case-insensitive comparison key, matching the `lower(repo_url)` unique index. */
export const repoUrlKey = (canonical: string) => canonical.toLowerCase();
