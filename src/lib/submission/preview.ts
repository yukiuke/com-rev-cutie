import { eq } from "drizzle-orm";
import { projects } from "@db/schema";
import { enabledForgeProviders, type ForgeProviderId } from "@/lib/auth/providers";
import type { Database } from "@/lib/db";
import { fetchRepoPreview, type RepoPreview } from "@/lib/forge";
import { searchGames } from "@/lib/games/catalog";
import type { GameSearchResult } from "@/lib/games/types";
import { parseRepoUrl } from "@/lib/repoUrl";
import { type Actor, findProjectByRepoUrl, MutationError, repoOwnerAccount } from "@/lib/services/mutations";
import { ownerSlug, suggest, type Suggestions } from "./suggest";

export type MaintainerStatus =
  /** A linked forge account owns the repo: submitter becomes the verified maintainer. */
  | "owner"
  /** No account linked on the repo's forge yet. */
  | "link_account"
  /** The repo's forge has no sign-in configured on this site, so nobody can link it. */
  | "signin_unavailable"
  /** Linked account doesn't match the repo owner. */
  | "not_owner"
  /** Ownership can't be verified on this forge (Codeberg). */
  | "unverifiable";

export interface ProjectRef {
  id: string;
  slug: string;
  name: string;
}

export interface SubmissionPreview {
  repo: Omit<RepoPreview, "readme">;
  suggestions: Suggestions;
  /** Already listed: submission is blocked and the form links here instead. */
  duplicate: ProjectRef | null;
  /** Fork parent that is already listed. */
  parent: ProjectRef | null;
  maintainer: MaintainerStatus;
  games: GameSearchResult | null;
}

export function maintainerStatus(
  actor: Pick<Actor, "forgeLogins">,
  repoUrl: string,
  forges: ForgeProviderId[] = enabledForgeProviders(),
): MaintainerStatus {
  const owner = repoOwnerAccount(repoUrl);
  if (!owner) return "unverifiable";
  const login = actor.forgeLogins[owner.provider];
  if (!login) return forges.includes(owner.provider) ? "link_account" : "signin_unavailable";
  return login.toLowerCase() === owner.owner ? "owner" : "not_owner";
}

export async function isSlugTaken(db: Database, slug: string): Promise<boolean> {
  const [row] = await db.select({ id: projects.id }).from(projects).where(eq(projects.slug, slug)).limit(1);
  return !!row;
}

async function withRef(db: Database, url: string | null): Promise<ProjectRef | null> {
  if (!url) return null;
  const row = await findProjectByRepoUrl(db, url);
  return row ? { id: row.id, slug: row.slug, name: row.name } : null;
}

/** Fetches the repo (cached) and derives everything the submission form can prefill. */
export async function buildSubmissionPreview(
  db: Database,
  actor: Pick<Actor, "forgeLogins">,
  repoUrl: string,
): Promise<SubmissionPreview> {
  const ref = parseRepoUrl(repoUrl);
  if (!ref) throw new MutationError(400, "That repository URL isn't supported.");

  const preview = await fetchRepoPreview(ref).catch((err: unknown) => {
    console.warn("[submit] repo preview failed", err);
    throw new MutationError(400, `Couldn't reach ${ref.host} right now. Fill the form in by hand or try again.`);
  });
  if (!preview) throw new MutationError(404, `No public repository at that URL on ${ref.host}.`);

  const suggestions = suggest(preview);
  const [duplicate, parent, slugTaken, games] = await Promise.all([
    withRef(db, preview.canonicalUrl),
    withRef(db, preview.parentUrl),
    isSlugTaken(db, suggestions.slug),
    suggestions.gameQuery ? searchGames(db, suggestions.gameQuery).catch(() => null) : Promise.resolve(null),
  ]);
  if (slugTaken) suggestions.slug = ownerSlug(preview);

  return {
    repo: { ...preview, readme: undefined } as Omit<RepoPreview, "readme">,
    suggestions,
    duplicate,
    parent,
    maintainer: maintainerStatus(actor, preview.canonicalUrl),
    games,
  };
}
