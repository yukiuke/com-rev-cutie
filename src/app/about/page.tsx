import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "About Us",
  description: "Why Community Review Cutie exists, what we rates, and how we decide whose opinion to trust.",
};

function Quote({ children }: { children: React.ReactNode }) {
  return (
    <blockquote className="border-l-2 border-lineage pl-4 text-lg leading-snug font-semibold text-card">
      &ldquo;{children}&rdquo;
    </blockquote>
  );
}

const AXES: { name: string; question: string; answer: string }[] = [
  {
    name: "Performance",
    question: "Does it actually run well?",
    answer: "Frame rate, input delay, glitches, and parity with the original release and hardware.",
  },
  {
    name: "Originality",
    question: "Is this slop?",
    answer:
      "Rated by the community, and weighted heaviest for developers. Anything under 2.5 loses 35% of its Signal, so clones sink below the work they copied.",
  },
  {
    name: "Completeness",
    question: "Is it finished, or was it thrown out for clout?",
    answer: "How much of the game works: modes, characters, netplay, menus.",
  },
  {
    name: "Setup ease",
    question: "Can a normal person get it running?",
    answer: "How painful it is to install, configure, and supply your own game files.",
  },
  {
    name: "Security",
    question: "Will it hurt my machine?",
    answer:
      "A 0 to 100 trust index built from open source, reproducible CI builds, VirusTotal scans, and evidence-backed reports. Low trust throttles a project's ranking no matter how good the reviews are.",
  },
];

const DEFENSES: [string, string][] = [
  ["Linked accounts set your weight.", "A GitHub developer counts 1.6x, a Discord or Steam account 1.0x, an email address 0.4x."],
  ["Burner accounts start at half weight.", "New accounts ramp up to full weight over 180 days."],
  ["No grading your own homework.", "A maintainer's ratings of their own project don't count, and they can't file security reports against it."],
  ["One review per release.", "You can't stack votes. Review the next version instead."],
  ["Old reviews fade.", "Each newer release shrinks a review's weight, so fixed bugs stop dragging a score down."],
  ["Virus claims need receipts.", "Security reports require a VirusTotal, Hybrid Analysis, or Any.Run link and don't count until verified."],
];

const REFUSALS = [
  "Host downloads. We link to repositories on GitHub, GitLab, and Codeberg, and publish SHA-256 hashes so you can check what you got.",
  "Index anything else. Repository links from any other host are rejected.",
  "Let one loud account decide. Every score starts at a neutral 3.2 and only moves as weighted reviews pile up.",
  "Hide the math. The scoring rules are on the homepage and in the FAQ, and the hover view on each card shows exactly where its points went.",
];

export default function AboutPage() {
  return (
    <main className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-4 px-4 py-6 sm:px-6 lg:grid-cols-6">
      <section className="tile-dark flex flex-col gap-5 p-6 sm:p-10 lg:col-span-4">
        <div>
          <p className="text-xs font-semibold tracking-[0.2em] text-safe uppercase">About us</p>
          <h1 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">
            There&apos;s 💩 Everywhere.
          </h1>
        </div>
        <p className="max-w-2xl text-card/70">
          The scene is flooded with decomps, recomps, ports, mods, and plugins that all claim to be the best.
          Some are years of careful work. Others are fucking trash or worse, actively harmful. This site attempts
          to tell them apart, it was built around:
        </p>
        <div className="flex flex-col gap-4">
          <Quote>Is this a needless duplicate of something without adding significant value?</Quote>
          <Quote>Is this just someone trying to throw something out there for clout?</Quote>
          <Quote>Has this been scanned for security?</Quote>
        </div>
      </section>

      <section className="tile flex flex-col gap-3 p-6 lg:col-span-2">
        <h2 className="text-sm font-bold tracking-wide text-ink/70 uppercase">The catch</h2>
        <p className="text-sm leading-relaxed text-ink/80">
          Ratings comes from people, and people are biased. Exaggerations, brigades, and open account creation can poison
          project reviews. So we try not to count opinions, we weigh them by how much we can trust the account behind them.
        </p>
        <Link
          href="/faq#review-weight"
          className="mt-auto w-fit text-sm font-semibold underline-offset-2 hover:underline"
        >
          How review weight works
        </Link>
      </section>

      <section aria-labelledby="axes-heading" className="lg:col-span-6">
        <h2 id="axes-heading" className="mb-3 px-1 text-sm font-bold tracking-wide text-ink/70 uppercase">
          What we rate
        </h2>
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {AXES.map((a) => (
            <li key={a.name} className="tile flex flex-col gap-2 p-5">
              <span className="pill w-fit bg-ink text-card">{a.name}</span>
              <p className="font-bold leading-tight">{a.question}</p>
              <p className="text-sm text-ink/70">{a.answer}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="tile flex flex-col gap-3 p-6 lg:col-span-3">
        <h2 className="text-sm font-bold tracking-wide text-ink/70 uppercase">How we keep the crowd honest</h2>
        <ul className="flex flex-col gap-2.5 text-sm">
          {DEFENSES.map(([title, body]) => (
            <li key={title}>
              <span className="font-semibold">{title}</span> <span className="text-ink/70">{body}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="tile-dark flex flex-col gap-3 p-6 lg:col-span-3">
        <h2 className="text-sm font-bold tracking-wide text-card/70 uppercase">What we refuse to do</h2>
        <ul className="flex flex-col gap-2.5 text-sm text-card/80">
          {REFUSALS.map((r) => (
            <li key={r} className="flex gap-2">
              <span aria-hidden className="font-mono text-lineage">
                ×
              </span>
              <span>{r}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="tile flex flex-col items-start gap-3 p-6 sm:flex-row sm:items-center sm:justify-between lg:col-span-6">
        <p className="text-sm text-ink/80">
          <span className="font-semibold text-ink">Initially built for the FGC.</span> Rate what you run, so the next player
          doesn&apos;t have to guess.
        </p>
        <div className="flex gap-2">
          <Link href="/faq" className="rounded-full border border-ink/15 px-4 py-1.5 text-sm font-semibold">
            Read the FAQ
          </Link>
          <Link href="/signin" className="rounded-full bg-cta px-4 py-1.5 text-sm font-semibold text-ink">
            Sign in to review
          </Link>
        </div>
      </section>
    </main>
  );
}
