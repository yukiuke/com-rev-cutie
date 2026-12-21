import type { Metadata } from "next";
import Link from "next/link";
import { configuredProviders } from "@/auth";
import { signInAction } from "@/app/actions";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

const TIER_HINT: Record<string, string> = {
  github: "Developer tier (1.6x weight) with public repos",
  gitlab: "Developer tier (1.6x weight) with public repos",
  discord: "Community tier (1.0x weight)",
};

export default function SignInPage() {
  const providers = configuredProviders();
  const oauth = providers.filter((p) => p.id !== "nodemailer");
  const hasEmail = providers.some((p) => p.id === "nodemailer");

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
      <Link href="/" className="text-sm font-medium opacity-70 hover:opacity-100">
        ← Back to the hub
      </Link>
      <section className="tile-dark p-6">
        <h1 className="text-2xl font-bold">Sign in</h1>
        <p className="mt-1 text-sm text-card/70">
          Your sign-in method sets your review weight. Linked forge accounts carry more trust.
        </p>
      </section>

      {oauth.map((p) => (
        <form key={p.id} action={signInAction} className="tile p-4">
          <input type="hidden" name="provider" value={p.id} />
          <button
            type="submit"
            className="flex w-full items-center justify-between rounded-xl bg-cta px-4 py-3 font-semibold text-ink transition hover:brightness-105"
          >
            <span>Continue with {p.name}</span>
            <span className="text-xs font-medium opacity-80">{TIER_HINT[p.id]}</span>
          </button>
        </form>
      ))}

      {hasEmail && (
        <form action={signInAction} className="tile flex flex-col gap-3 p-4">
          <input type="hidden" name="provider" value="nodemailer" />
          <label htmlFor="email" className="text-sm font-semibold">
            Email magic link <span className="font-normal opacity-60">· Unverified tier (0.4x weight)</span>
          </label>
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="email"
            className="rounded-xl border border-ink/10 bg-canvas px-3 py-2"
            placeholder="you@example.com"
          />
          <button type="submit" className="rounded-xl bg-ink px-4 py-2 font-semibold text-card">
            Send link
          </button>
        </form>
      )}

      {providers.length === 0 && (
        <p className="tile p-4 text-sm">
          No sign-in providers are configured. Add OAuth credentials to <code>.env</code>.
        </p>
      )}
    </main>
  );
}
