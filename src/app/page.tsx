import Link from "next/link";
import type { SearchState } from "@/components/bento/CommandSearchBar";
import { DiscoveryGrid } from "@/components/bento/DiscoveryGrid";
import { ForkLineageTree } from "@/components/bento/ForkLineageTree";
import { CurvePlot } from "@/components/charts/CurvePlot";
import { getEcosystemPulse, getFeaturedLineage, searchProjects } from "@/lib/queries";
import { securityGate } from "@/lib/scoring/bayesian";
import { ACCOUNT_AGE_RAMP_DAYS, accountAgeFactor, versionDecay } from "@/lib/scoring/weights";
import { projectSearchSchema, type ProjectSearchInput } from "@/lib/validation/schemas";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const EMPTY_HUB_SEARCH: ProjectSearchInput = projectSearchSchema.parse({});

async function parseHubSearch(sp: SearchParams) {
  const raw = await sp;
  const flat = Object.fromEntries(
    Object.entries(raw).flatMap(([k, v]) => (v === undefined ? [] : [[k, Array.isArray(v) ? (v[0] ?? "") : v]])),
  );
  const parsed = projectSearchSchema.safeParse(flat);
  return parsed.success ? parsed.data : EMPTY_HUB_SEARCH;
}

function toSearchState(input: ProjectSearchInput): SearchState {
  return {
    q: input.q,
    types: input.type,
    os: input.os,
    hideLowOriginality: input.hideLowOriginality,
  };
}

export const dynamic = "force-dynamic";

function Hero() {
  return (
    <div className="relative z-10 mx-auto max-w-2xl text-center">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 left-1/2 -z-10 size-[28rem] -translate-x-1/2 rounded-full bg-cta/25 blur-3xl"
      />
      <p className="text-xs font-semibold tracking-[0.2em] text-safe uppercase">Driven by Community</p>
      <h1 className="mt-3 text-4xl font-black tracking-tight text-card sm:text-5xl">
        Game project quality accuracy &amp; security
      </h1>
      <p className="mt-4 text-base text-card/70">
        Trust-weighted, version-pinned reviews of decomps, recomps, ports, mods, and plugins. Developer
        accounts count more, self-reviews don&apos;t count.
      </p>
    </div>
  );
}

function ExplainerItem({
  chart,
  caption,
  children,
}: {
  chart: React.ReactNode;
  caption: string;
  children: React.ReactNode;
}) {
  return (
    <li className="grid grid-cols-[1fr_5.5rem] items-center gap-3">
      <span>{children}</span>
      <figure className="flex flex-col gap-0.5">
        {chart}
        <figcaption className="text-center font-mono text-[9px] whitespace-nowrap text-card/50">{caption}</figcaption>
      </figure>
    </li>
  );
}

function ScoringExplainer() {
  return (
    <section className="tile-dark flex flex-col gap-3 p-6 lg:col-span-2">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold tracking-wide text-card/70 uppercase">How the signal works</h2>
        <Link href="/faq" className="text-xs font-semibold text-cta underline-offset-2 hover:underline">
          Full FAQ
        </Link>
      </div>
      <ul className="flex flex-col gap-3 text-sm text-card/80">
        <ExplainerItem
          chart={
            <CurvePlot
              f={accountAgeFactor}
              domain={[0, 240]}
              range={[0, 1]}
              markers={[ACCOUNT_AGE_RAMP_DAYS]}
              label={`Account age factor rises from 0.5 to 1.0 over ${ACCOUNT_AGE_RAMP_DAYS} days`}
            />
          }
          caption="age 0–240d"
        >
          <span className="font-semibold text-safe">Tiered trust.</span> GitHub/GitLab developers weigh 1.6x,
          community 1.0x, unverified 0.4x. New accounts ramp up over 180 days.
        </ExplainerItem>
        <ExplainerItem
          chart={
            <CurvePlot
              f={versionDecay}
              domain={[0, 6]}
              range={[0, 1]}
              label="Review weight decays exponentially with each newer release, to about 12% after six"
            />
          }
          caption="releases 0–6"
        >
          <span className="font-semibold text-safe">Version decay.</span> Reviews of older releases fade by
          e<sup>-0.35</sup> per newer release.
        </ExplainerItem>
        <ExplainerItem
          chart={
            <CurvePlot
              f={securityGate}
              domain={[0, 100]}
              range={[0, 1]}
              markers={[30, 60]}
              samples={400}
              label="Security gate multiplier: 0.1x below trust index 30, 0.5x from 30 to 60, 1.0x at 60 and above"
            />
          }
          caption="trust 0–100"
        >
          <span className="font-semibold text-safe">Security gate.</span> Low trust index multiplies the
          signal down to 0.1x. Verified threats reset when a fixed release ships.
        </ExplainerItem>
        <li>
          <span className="font-semibold text-safe">Anti-slop.</span> Forks rated below 2.5 originality are
          dampened so upstream work ranks first.
        </li>
      </ul>
    </section>
  );
}

export default async function Home({ searchParams }: { searchParams: SearchParams }) {
  const input = await parseHubSearch(searchParams);
  const initialSearch = toSearchState(input);
  const [initial, pulse, lineage] = await Promise.all([
    searchProjects({ ...input, limit: 24 }),
    getEcosystemPulse(),
    getFeaturedLineage(),
  ]);

  return (
    <main className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-4 px-4 py-6 sm:px-6 lg:grid-cols-6">
      <DiscoveryGrid initial={initial} initialSearch={initialSearch} header={<Hero />} pulse={pulse} />
      {lineage.length > 0 && (
        <div className="tile p-6 lg:col-span-4">
          <ForkLineageTree nodes={lineage} title="Featured fork lineage" />
        </div>
      )}
      <ScoringExplainer />
    </main>
  );
}
