import Link from "next/link";
import { TYPE_LABELS } from "@/lib/constants";
import type { SubmissionPreview } from "@/lib/submission/preview";

const FORGE_LABEL: Record<string, string> = { "github.com": "GitHub", "gitlab.com": "GitLab" };

function maintainerText(status: SubmissionPreview["maintainer"], host: string): { pill: string | null; text: React.ReactNode } {
  const forge = FORGE_LABEL[host] ?? host;
  switch (status) {
    case "owner":
      return { pill: "Verified maintainer", text: "Your linked account owns this repo, so you'll be its verified maintainer and can publish releases." };
    case "link_account":
      return {
        pill: null,
        text: (
          <>
            Own this repo?{" "}
            <Link href="/settings/accounts" className="font-semibold text-card underline">
              Link the {forge} account
            </Link>{" "}
            that owns it before submitting to claim it.
          </>
        ),
      };
    case "signin_unavailable":
      return { pill: null, text: `${forge} sign-in isn't set up on this site yet, so the project starts without a maintainer.` };
    case "not_owner":
      return { pill: null, text: "You're submitting someone else's project. That's fine; the owner can claim it later." };
    case "unverifiable":
      return { pill: null, text: "Codeberg ownership can't be verified yet, so the project starts without a maintainer." };
  }
}

/** "We found" summary of the repo, shown as a dark tile. All repo text renders as plain text. */
export function RepoPreviewCard({ preview }: { preview: SubmissionPreview }) {
  const { repo, suggestions, parent, maintainer } = preview;
  const m = maintainerText(maintainer, repo.host);
  return (
    <section aria-labelledby="found-heading" className="tile-dark flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="found-heading" className="text-sm font-bold tracking-wide text-card/70 uppercase">
          We found
        </h2>
        <a
          href={repo.canonicalUrl}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="truncate font-mono text-xs text-card/80 underline-offset-2 hover:underline"
        >
          {repo.canonicalUrl.replace(/^https:\/\//, "")}
        </a>
      </div>

      {repo.description && <p className="text-sm text-card/90">{repo.description}</p>}

      <ul className="flex flex-wrap gap-1.5" aria-label="Detected details">
        {suggestions.type && <li className="pill bg-cta text-ink">{TYPE_LABELS[suggestions.type]}</li>}
        {repo.license ? (
          <li className="pill bg-safe text-ink">Open source · {repo.license}</li>
        ) : (
          <li className="pill bg-card/10 text-card">No license detected</li>
        )}
        {repo.isFork && (
          <li className="pill bg-lineage text-ink">{parent ? `Fork of ${parent.name}` : "Fork (parent not listed)"}</li>
        )}
        {repo.archived && <li className="pill bg-card/10 text-card">Archived</li>}
        <li className="pill bg-card/10 text-card">
          {repo.releases.length === 0 ? "No releases yet" : `${repo.releases.length} recent release${repo.releases.length === 1 ? "" : "s"}`}
        </li>
        {repo.topics.slice(0, 6).map((t) => (
          <li key={t} className="pill bg-card/10 font-mono normal-case text-card/80">
            {t}
          </li>
        ))}
      </ul>

      <p className="flex flex-wrap items-center gap-2 text-sm text-card/80">
        {m.pill && <span className="pill bg-safe text-ink">{m.pill}</span>}
        <span>{m.text}</span>
      </p>
    </section>
  );
}
