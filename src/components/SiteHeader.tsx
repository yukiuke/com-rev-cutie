import Link from "next/link";
import { signOutAction } from "@/app/actions";
import { HelpLink } from "@/components/HelpLink";
import type { ViewerSession } from "@/components/providers/UserContextProvider";
import { isStaff } from "@/lib/auth/permissions";
import { TIER_LABEL } from "@/lib/format";

export function SiteHeader({ session }: { session: ViewerSession | null }) {
  return (
    <header className="mx-auto flex w-full max-w-7xl items-center justify-between px-4 pt-4 sm:px-6">
      <Link href="/" className="flex items-center gap-2 font-bold tracking-tight">
        <span aria-hidden className="grid size-8 place-items-center rounded-xl bg-ink font-mono text-sm text-safe">
          CR
        </span>
        <span className="hidden sm:inline">Community Review Cutie</span>
      </Link>
      {session ? (
        <div className="flex items-center gap-2">
          <Link href="/submit" className="text-sm font-semibold underline-offset-4 hover:underline">
            Submit
          </Link>
          {isStaff(session.role) && (
            <Link href="/admin" className="text-sm font-semibold underline-offset-4 hover:underline">
              Admin
            </Link>
          )}
          <Link
            href="/settings/accounts"
            title="Linked accounts"
            className="text-sm font-semibold underline-offset-4 hover:underline"
          >
            @{session.username}
          </Link>
          <span className="flex items-center gap-1">
            <span className="pill bg-ink text-card">{TIER_LABEL[session.tier]}</span>
            <HelpLink id="trust-tiers" label="What do trust tiers mean?" />
          </span>
          <form action={signOutAction}>
            <button type="submit" className="text-xs font-semibold text-ink/60 hover:text-ink">
              Sign out
            </button>
          </form>
        </div>
      ) : (
        <Link
          href="/signin"
          className="rounded-full bg-cta px-4 py-1.5 text-sm font-semibold text-ink transition hover:brightness-105"
        >
          Sign in
        </Link>
      )}
    </header>
  );
}
