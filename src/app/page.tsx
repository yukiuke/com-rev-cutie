import { DiscoveryGrid } from "@/components/bento/DiscoveryGrid";
import { EcosystemPulse } from "@/components/bento/EcosystemPulse";
import { ForkLineageTree } from "@/components/bento/ForkLineageTree";
import { getEcosystemPulse, getFeaturedLineage, searchProjects } from "@/lib/queries";

export const dynamic = "force-dynamic";

function Hero() {
  return (
    <div className="relative z-10 mx-auto max-w-2xl text-center">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 left-1/2 -z-10 size-[28rem] -translate-x-1/2 rounded-full bg-cta/25 blur-3xl"
      />
      <p className="text-xs font-semibold tracking-[0.2em] text-safe uppercase">FGC preservation, rated honestly</p>
      <h1 className="mt-3 text-4xl font-black tracking-tight text-card sm:text-5xl">
        Which build should you actually run?
      </h1>
      <p className="mt-4 text-base text-card/70">
        Trust-weighted, version-pinned reviews of decomps, recomps, ports, mods, and plugins. Developer
        accounts count more, self-reviews count zero, and every score shows its security posture.
      </p>
    </div>
  );
}

function ScoringExplainer() {
  return (
    <section className="tile-dark flex flex-col gap-3 p-6 lg:col-span-2">
      <h2 className="text-sm font-bold tracking-wide text-card/70 uppercase">How the signal works</h2>
      <ul className="flex flex-col gap-2 text-sm text-card/80">
        <li>
          <span className="font-semibold text-safe">Tiered trust.</span> GitHub/GitLab developers weigh 1.6x,
          community 1.0x, unverified 0.4x. New accounts ramp up over 180 days.
        </li>
        <li>
          <span className="font-semibold text-safe">Version decay.</span> Reviews of older releases fade by
          e<sup>-0.35</sup> per newer release.
        </li>
        <li>
          <span className="font-semibold text-safe">Security gate.</span> Low trust index multiplies the
          signal down to 0.1x. Verified threats reset when a fixed release ships.
        </li>
        <li>
          <span className="font-semibold text-safe">Anti-slop.</span> Forks rated below 2.5 originality are
          dampened so upstream work ranks first.
        </li>
      </ul>
    </section>
  );
}

export default async function Home() {
  const [initial, pulse, lineage] = await Promise.all([
    searchProjects({ q: "", type: [], os: [], hideLowOriginality: false, limit: 24 }),
    getEcosystemPulse(),
    getFeaturedLineage(),
  ]);

  return (
    <main className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-4 px-4 py-6 sm:px-6 lg:grid-cols-6">
      <DiscoveryGrid initial={initial} header={<Hero />} aside={<EcosystemPulse pulse={pulse} />} />
      {lineage.length > 0 && (
        <div className="tile p-6 lg:col-span-4">
          <ForkLineageTree nodes={lineage} title="Featured fork lineage" />
        </div>
      )}
      <ScoringExplainer />
    </main>
  );
}
