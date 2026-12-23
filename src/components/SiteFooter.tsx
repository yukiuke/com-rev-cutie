import Link from "next/link";

const LINKS = [
  { href: "/about", label: "About Us" },
  { href: "/faq", label: "FAQ" },
] as const;

export function SiteFooter() {
  return (
    <footer className="mx-auto mt-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 pt-6 pb-8 text-xs text-ink/50 sm:px-6">
      <nav aria-label="Site" className="flex items-center gap-4">
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className="font-semibold hover:text-ink">
            {l.label}
          </Link>
        ))}
      </nav>
      <p>
        <kbd className="rounded border border-ink/15 px-1 font-mono">Ctrl</kbd> /{" "}
        <kbd className="rounded border border-ink/15 px-1 font-mono">⌘</kbd>{" "}
        <kbd className="rounded border border-ink/15 px-1 font-mono">K</kbd> searches the{" "}
        <Link href="/" className="font-semibold hover:text-ink">
          hub
        </Link>
      </p>
    </footer>
  );
}
