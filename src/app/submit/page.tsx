import type { Metadata } from "next";
import Link from "next/link";
import { SubmitProjectForm } from "@/components/submit/SubmitProjectForm";
import { HelpLink } from "@/components/HelpLink";
import { enabledOAuthProviders, orList, PROVIDER_LABEL } from "@/lib/auth/providers";
import { atLeast } from "@/lib/auth/tiers";
import { TIER_LABEL } from "@/lib/format";
import { igdbEnabled } from "@/lib/games/igdb";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Submit a project" };
export const dynamic = "force-dynamic";

export default async function SubmitPage() {
  const viewer = await getViewer();
  const communityProviders = enabledOAuthProviders();

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6">
      <Link href="/" className="text-sm font-medium opacity-70 hover:opacity-100">
        ← Back to the hub
      </Link>

      <section className="tile-dark p-6">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          Submit a project <HelpLink id="submit-project" label="How do I submit a project?" />
        </h1>
        <p className="mt-1 text-sm text-card/70">
          Paste the repository link and we&apos;ll fill in what we can from GitHub, GitLab or Codeberg. You check it,
          pick the game, and submit. Releases are picked up from the repo automatically.
        </p>
      </section>

      {!viewer ? (
        <p className="tile p-5 text-sm">
          <Link href="/signin" className="font-semibold underline">
            Sign in
          </Link>{" "}
          to submit a project.
        </p>
      ) : !atLeast(viewer.tier, "tier_1_community") ? (
        <p className="tile p-5 text-sm">
          Submitting needs the <span className="font-semibold">{TIER_LABEL.tier_1_community}</span> tier or higher.
          You&apos;re {TIER_LABEL[viewer.tier]}.{" "}
          {communityProviders.length > 0 ? (
            <>
              <Link href="/settings/accounts" className="font-semibold underline">
                Link a {orList(communityProviders.map((p) => PROVIDER_LABEL[p]))} account
              </Link>{" "}
              to get there.
            </>
          ) : (
            "No sign-in that grants it is set up on this site yet."
          )}
        </p>
      ) : (
        <SubmitProjectForm igdbEnabled={igdbEnabled()} />
      )}
    </main>
  );
}
