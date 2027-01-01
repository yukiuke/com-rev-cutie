import type { ProjectType, VerificationTier } from "@db/schema";
import type { EcosystemPulse as Pulse } from "@/lib/queries";
import { typeLabel } from "@/lib/format";
import { MiniBars } from "@/components/charts/MiniBars";
import { SegmentedBar } from "@/components/charts/SegmentedBar";
import { Sparkline } from "@/components/charts/Sparkline";

const TYPE_SHADES: Record<ProjectType, string> = {
  decomp: "bg-ink",
  recomp: "bg-ink/60",
  port: "bg-cta",
  mod: "bg-cta/50",
  plugin: "bg-ink/25",
};

const TIERS: { tier: VerificationTier; label: string; shade: string }[] = [
  { tier: "tier_0_unverified", label: "Unverified", shade: "bg-ink/20" },
  { tier: "tier_1_community", label: "Community", shade: "bg-cta/50" },
  { tier: "tier_2_developer", label: "Developer", shade: "bg-cta" },
  { tier: "tier_3_maintainer", label: "Maintainer", shade: "bg-ink" },
];

/** Matches the securityGate thresholds (30 and 60) on a 0-100 axis. */
const GATE_GUIDES = [0.3, 0.6];

function trustBarClass(bucket: number, buckets: number): string {
  const lower = (bucket / buckets) * 100;
  if (lower < 30) return "fill-lineage";
  if (lower < 60) return "fill-cta";
  return "fill-safe";
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function Tile({
  label,
  value,
  hint,
  chart,
  dark = false,
}: {
  label: string;
  value: string | number;
  hint: string;
  chart?: React.ReactNode;
  dark?: boolean;
}) {
  return (
    <div className={`${dark ? "tile-dark" : "tile"} flex flex-col justify-between gap-2 p-4`}>
      <span className={`text-[11px] font-semibold tracking-wide uppercase ${dark ? "text-card/60" : "text-ink/50"}`}>
        {label}
      </span>
      <span className={`font-mono text-3xl font-bold tabular-nums ${dark ? "text-safe" : "text-ink"}`}>{value}</span>
      {chart}
      <span className={`text-xs ${dark ? "text-card/60" : "text-ink/60"}`}>{hint}</span>
    </div>
  );
}

export function EcosystemPulse({
  pulse,
  onSelectType,
}: {
  pulse: Pulse;
  onSelectType?: (type: ProjectType) => void;
}) {
  const types = (Object.entries(pulse.typeCounts) as [ProjectType, { total: number; forks: number }][]).filter(
    ([, c]) => c.total > 0,
  );
  const dailyTotal = pulse.reviewsDaily.reduce((s, n) => s + n, 0);
  const buckets = pulse.trustHistogram.length;

  return (
    <section aria-label="Ecosystem pulse" className="grid grid-cols-2 gap-3 lg:col-span-2">
      <Tile
        label="Indexed projects"
        value={pulse.projects}
        hint={`${pulse.forks} tracked forks`}
        chart={
          <SegmentedBar
            label="Indexed projects by type; select a type to filter results"
            className="h-2.5"
            segments={types.map(([t, c]) => ({
              key: t,
              value: c.total,
              className: TYPE_SHADES[t],
              label: `${typeLabel(t)}: ${c.total}${c.forks ? ` (${plural(c.forks, "fork")})` : ""}`,
              inner: { fraction: c.forks / c.total, className: "bg-lineage" },
              onClick: onSelectType ? () => onSelectType(t) : undefined,
            }))}
          />
        }
      />
      <Tile
        label="Weighted reviews"
        value={pulse.reviews}
        hint={`+${pulse.reviewsThisWeek} this week`}
        chart={
          <Sparkline
            values={pulse.reviewsDaily}
            className="h-6 w-full"
            label={`Reviews per day over the last ${pulse.reviewsDaily.length} days: ${dailyTotal} total, peak ${Math.max(0, ...pulse.reviewsDaily)}`}
          />
        }
      />
      <Tile
        label="Verified devs"
        value={pulse.verifiedDevelopers}
        hint="GitHub / GitLab linked"
        chart={
          <SegmentedBar
            className="h-2.5"
            label={`Users by trust tier: ${TIERS.map((t) => `${t.label} ${pulse.tierCounts[t.tier]}`).join(", ")}`}
            segments={TIERS.map((t) => ({
              key: t.tier,
              value: pulse.tierCounts[t.tier],
              className: t.shade,
              label: `${t.label}: ${pulse.tierCounts[t.tier]}`,
            }))}
          />
        }
      />
      <Tile
        dark
        label="Avg trust index"
        value={pulse.avgTrustIndex}
        hint="Security Trust Index /100"
        chart={
          <MiniBars
            values={pulse.trustHistogram}
            className="h-7 w-full text-card"
            guides={GATE_GUIDES}
            barClassName={(i) => trustBarClass(i, buckets)}
            label={`Projects by Security Trust Index: ${pulse.trustHistogram
              .map((n, i) => `${i * (100 / buckets)}-${(i + 1) * (100 / buckets)}: ${n}`)
              .join(", ")}`}
          />
        }
      />
    </section>
  );
}
