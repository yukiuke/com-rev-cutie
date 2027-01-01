import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col items-center gap-4 px-6 py-24 text-center">
      <p className="font-mono text-6xl font-black">404</p>
      <p className="text-ink/70">That project isn&apos;t indexed (yet).</p>
      <Link href="/" className="rounded-full bg-cta px-4 py-2 text-sm font-semibold text-ink">
        Back to the hub
      </Link>
    </main>
  );
}
