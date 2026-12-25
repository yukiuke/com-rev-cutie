import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { configuredProviders } from "@/auth";
import { signInAction } from "@/app/actions";
import { UnlinkButton } from "@/components/settings/UnlinkButton";
import { enabledForgeProviders, orList, PROVIDER_LABEL as LABELS } from "@/lib/auth/providers";
import { authErrorMessage } from "@/lib/authErrors";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { TIER_LABEL } from "@/lib/format";
import { listLinkedAccounts } from "@/lib/services/accounts";
import { getViewer } from "@/lib/viewer";

export const metadata: Metadata = { title: "Linked accounts" };
export const dynamic = "force-dynamic";

const PROVIDER_LABEL: Record<string, string> = LABELS;

export default async function LinkedAccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const viewer = await getViewer();
  if (!viewer) redirect("/signin");

  const { error } = await searchParams;
  const errorMessage = authErrorMessage(error);
  const { accounts, verifiedEmail } = await listLinkedAccounts(db(), viewer.id);
  const linked = new Set(accounts.map((a) => a.provider));

  const oauthAvailable = configuredProviders()
    .filter((p) => p.id !== "nodemailer")
    .map((p) => p.id);
  const available = [...oauthAvailable, ...(env().AUTH_STEAM_ENABLED ? ["steam"] : [])].filter(
    (id) => !linked.has(id),
  );
  const hasForge = linked.has("github") || linked.has("gitlab");
  const forgeNames = orList(enabledForgeProviders().map((p) => LABELS[p]));

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-6">
      <Link href="/" className="text-sm font-medium opacity-70 hover:opacity-100">
        ← Back to the hub
      </Link>

      <section className="tile-dark p-6">
        <h1 className="text-2xl font-bold">Linked accounts</h1>
        <p className="mt-1 text-sm text-card/70">
          Signed in as <span className="font-semibold text-card">@{viewer.username}</span> ·{" "}
          {TIER_LABEL[viewer.tier]}. Your username is just a display name
          {forgeNames ? `; project ownership is verified against the ${forgeNames} account linked here.` : "."}
        </p>
      </section>

      {errorMessage && (
        <p role="alert" className="tile border-2 border-lineage p-4 text-sm font-medium">
          {errorMessage}
        </p>
      )}

      {!hasForge && forgeNames && (
        <p className="tile p-4 text-sm">
          <span className="font-semibold">Maintain a project?</span> Link the {forgeNames} account that owns its
          repository to claim it and publish releases.
        </p>
      )}

      <section aria-labelledby="linked-heading" className="tile flex flex-col gap-3 p-4">
        <h2 id="linked-heading" className="text-sm font-bold uppercase tracking-wide text-ink/60">
          Connected
        </h2>
        {accounts.length === 0 && !verifiedEmail && <p className="text-sm text-ink/70">Nothing linked yet.</p>}
        <ul className="flex flex-col divide-y divide-ink/10">
          {accounts.map((a) => {
            const label = PROVIDER_LABEL[a.provider] ?? a.provider;
            return (
              <li key={a.provider} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <p className="font-semibold">{label}</p>
                  <p className="truncate font-mono text-xs text-ink/70">
                    {a.login ? `${a.provider}/${a.login}` : "Login not recorded yet; refreshes on next sign-in"}
                  </p>
                </div>
                <UnlinkButton provider={a.provider} label={label} />
              </li>
            );
          })}
          {verifiedEmail && (
            <li className="flex items-center justify-between gap-4 py-3">
              <div className="min-w-0">
                <p className="font-semibold">Email</p>
                <p className="truncate font-mono text-xs text-ink/70">{verifiedEmail}</p>
              </div>
              <span className="pill bg-ink text-card">Magic link</span>
            </li>
          )}
        </ul>
      </section>

      {available.length > 0 && (
        <section aria-labelledby="available-heading" className="tile flex flex-col gap-3 p-4">
          <h2 id="available-heading" className="text-sm font-bold uppercase tracking-wide text-ink/60">
            Add a sign-in method
          </h2>
          <div className="flex flex-wrap gap-2">
            {available.map((id) =>
              id === "steam" ? (
                // Full-page navigation; see the Steam button on /signin for why this isn't <Link>.
                // eslint-disable-next-line @next/next/no-html-link-for-pages
                <a
                  key={id}
                  href="/api/auth/steam/login"
                  className="rounded-xl bg-cta px-4 py-2 text-sm font-semibold text-ink transition hover:brightness-105"
                >
                  Connect Steam
                </a>
              ) : (
                <form key={id} action={signInAction}>
                  <input type="hidden" name="provider" value={id} />
                  <input type="hidden" name="redirectTo" value="/settings/accounts" />
                  <button
                    type="submit"
                    className="rounded-xl bg-cta px-4 py-2 text-sm font-semibold text-ink transition hover:brightness-105"
                  >
                    Connect {PROVIDER_LABEL[id] ?? id}
                  </button>
                </form>
              ),
            )}
          </div>
        </section>
      )}
    </main>
  );
}
