import type { EcosystemPulse as Pulse } from "@/lib/queries";

function Tile({
  label,
  value,
  hint,
  dark = false,
}: {
  label: string;
  value: string | number;
  hint: string;
  dark?: boolean;
}) {
  return (
    <div className={`${dark ? "tile-dark" : "tile"} flex flex-col justify-between gap-2 p-4`}>
      <span className={`text-[11px] font-semibold tracking-wide uppercase ${dark ? "text-card/60" : "text-ink/50"}`}>
        {label}
      </span>
      <span className={`font-mono text-3xl font-bold tabular-nums ${dark ? "text-safe" : "text-ink"}`}>{value}</span>
      <span className={`text-xs ${dark ? "text-card/60" : "text-ink/60"}`}>{hint}</span>
    </div>
  );
}

export function EcosystemPulse({ pulse }: { pulse: Pulse }) {
  return (
    <section aria-label="Ecosystem pulse" className="grid grid-cols-2 gap-3 lg:col-span-2">
      <Tile label="Indexed projects" value={pulse.projects} hint={`${pulse.forks} tracked forks`} />
      <Tile label="Weighted reviews" value={pulse.reviews} hint={`+${pulse.reviewsThisWeek} this week`} />
      <Tile label="Verified devs" value={pulse.verifiedDevelopers} hint="GitHub / GitLab linked" />
      <Tile dark label="Avg trust index" value={pulse.avgTrustIndex} hint="Security Trust Index /100" />
    </section>
  );
}
