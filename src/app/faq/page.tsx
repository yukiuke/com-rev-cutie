import type { Metadata } from "next";
import Link from "next/link";
import { FAQ, FAQ_SECTIONS } from "@/content/faq";
import { FaqHashOpener } from "./FaqHashOpener";

export const metadata: Metadata = {
  title: "FAQ",
  description: "How to read scores, search, sign in, write reviews, and report security issues.",
};

export default function FaqPage() {
  return (
    <main className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-4 px-4 py-6 sm:px-6 lg:grid-cols-6">
      <FaqHashOpener />
      <section className="tile-dark flex flex-col gap-3 p-6 sm:p-10 lg:col-span-4">
        <p className="text-xs font-semibold tracking-[0.2em] text-safe uppercase">Help</p>
        <h1 className="text-3xl font-black tracking-tight sm:text-4xl">Frequently asked questions</h1>
        <p className="max-w-2xl text-card/70">
          What the numbers on a card mean, where the hidden controls are, and how to get your review counted. New
          here? Start with{" "}
          <Link href="/about" className="font-semibold text-cta underline-offset-2 hover:underline">
            why this site exists
          </Link>
          .
        </p>
      </section>

      <nav aria-label="FAQ sections" className="tile flex flex-col gap-2 p-5 lg:col-span-2">
        <h2 className="text-sm font-bold tracking-wide text-ink/70 uppercase">Jump to</h2>
        <ul className="flex flex-col gap-1 text-sm">
          {FAQ_SECTIONS.map((s) => (
            <li key={s.id}>
              <a href={`#${s.id}`} className="font-semibold underline-offset-2 hover:underline">
                {s.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      {FAQ_SECTIONS.map((s) => (
        <section
          key={s.id}
          id={s.id}
          aria-labelledby={`${s.id}-heading`}
          className="tile scroll-mt-6 p-5 sm:p-6 lg:col-span-6"
        >
          <h2 id={`${s.id}-heading`} className="mb-2 text-sm font-bold tracking-wide text-ink/70 uppercase">
            {s.title}
          </h2>
          <div className="divide-y divide-ink/10">
            {FAQ.filter((f) => f.section === s.id).map((f) => (
              <details key={f.id} id={f.id} className="group scroll-mt-6">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-3 font-semibold [&::-webkit-details-marker]:hidden">
                  {f.question}
                  <span
                    aria-hidden
                    className="grid size-6 shrink-0 place-items-center rounded-full bg-ink/5 font-mono text-ink/60 transition group-open:rotate-45"
                  >
                    +
                  </span>
                </summary>
                <div className="flex max-w-3xl flex-col gap-2 pb-4 text-sm leading-relaxed text-ink/80">
                  {f.answer}
                </div>
              </details>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}
