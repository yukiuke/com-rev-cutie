"use client";

import Link from "next/link";
import type { TargetOs } from "@db/schema";
import type { ProjectCard } from "@/lib/queries";
import { osShort, tagLabel } from "@/lib/format";
import { useUserContext } from "@/components/providers/UserContextProvider";
import { ForkIcon } from "@/components/icons";
import {
  securityGate,
  signalBreakdown,
  slopDampener,
  type DimensionScores,
} from "@/lib/scoring/bayesian";
import { formatDelta, seriesDelta } from "@/lib/scoring/history";
import { SegmentedBar, type Segment } from "@/components/charts/SegmentedBar";
import { Sparkline } from "@/components/charts/Sparkline";
import { osShade, OsShareBar } from "@/components/charts/OsShareBar";
import { AiTag, SecurityShield, SentimentPill, TypePill } from "./Pills";

const DIMENSIONS: { key: keyof DimensionScores; label: string; shade: string }[] = [
  { key: "performance", label: "Perf", shade: "bg-ink" },
  { key: "originality", label: "Orig", shade: "bg-ink/60" },
  { key: "completeness", label: "Comp", shade: "bg-cta" },
  { key: "setupEase", label: "Setup", shade: "bg-cta/50" },
];

const PENALTY_HATCH =
  "bg-[repeating-linear-gradient(135deg,var(--color-lineage)_0_3px,color-mix(in_srgb,var(--color-lineage)_35%,transparent)_3px_6px)]";

function penaltyReason(p: ProjectCard): string {
  const gated = securityGate(p.sti) < 1;
  const slop = slopDampener(p.originality) < 1;
  if (gated && slop) return "security gate and low-originality penalty";
  return gated ? "security gate" : "low-originality penalty";
}

function SignalComposition({ project }: { project: ProjectCard }) {
  const { contributions, lost } = signalBreakdown(project, project.sti);
  const computed = DIMENSIONS.reduce((s, d) => s + contributions[d.key], 0);
  // Stored signal is authoritative; rescale so segments add up to it exactly.
  const scale = computed > 0 ? project.signal / computed : 0;
  const segments: Segment[] = DIMENSIONS.map((d) => ({
    key: d.key,
    value: contributions[d.key] * scale,
    className: d.shade,
    label: `${d.label}: ${(contributions[d.key] * scale).toFixed(1)} pts`,
  }));
  if (lost >= 0.5) {
    segments.push({
      key: "lost",
      value: lost,
      className: PENALTY_HATCH,
      label: `${lost.toFixed(1)} pts lost to ${penaltyReason(project)}`,
    });
  }
  return (
    <div className="flex flex-col gap-1.5">
      <SegmentedBar
        segments={segments}
        max={100}
        className="h-2"
        label={`Signal ${Math.round(project.signal)} of 100: ${segments.map((s) => s.label).join(", ")}`}
      />
      <dl className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-[11px]">
        {DIMENSIONS.map((d) => (
          <div key={d.key} className="flex items-center gap-1">
            <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${d.shade}`} />
            <dt className="text-ink/60">{d.label}</dt>
            <dd className="ml-auto font-mono font-semibold tabular-nums">{project[d.key].toFixed(1)}</dd>
          </div>
        ))}
      </dl>
      {lost >= 0.5 && (
        <p className="flex items-center gap-1 text-[11px] text-ink/60">
          <span aria-hidden className={`h-1.5 w-3 rounded-full ${PENALTY_HATCH}`} />−{Math.round(lost)} pts from{" "}
          {penaltyReason(project)}
        </p>
      )}
    </div>
  );
}

function SignalTrend({ history }: { history: (number | null)[] }) {
  const change = seriesDelta(history);
  if (!change) {
    return <p className="mb-3 text-[11px] text-ink/50">30-day signal · Collecting history</p>;
  }
  const known = history.filter((v): v is number => v !== null);
  const domain: [number, number] = [Math.max(0, Math.min(...known) - 5), Math.min(100, Math.max(...known) + 5)];
  const tone = Math.round(change.delta) === 0 ? "text-ink/50" : change.delta > 0 ? "text-ink" : "text-lineage";
  return (
    <div className="mb-3 flex items-center gap-2.5">
      <span className="shrink-0 text-[11px] text-ink/60">30-day signal</span>
      <Sparkline
        values={history}
        domain={domain}
        endDot
        className="h-6 w-full min-w-0"
        strokeClassName="stroke-cta"
        fillClassName="fill-cta/15"
        label={`Signal over the last ${history.length} days: ${Math.round(change.first)} to ${Math.round(change.last)}`}
      />
      <span className={`shrink-0 font-mono text-xs font-bold tabular-nums ${tone}`}>{formatDelta(change.delta)}</span>
    </div>
  );
}

export function orderOsBreakdown(
  breakdown: ProjectCard["osBreakdown"],
  preferred: TargetOs | null,
): [TargetOs, { avg: number; count: number }][] {
  const entries = Object.entries(breakdown) as [TargetOs, { avg: number; count: number }][];
  return entries.sort(([a, av], [b, bv]) => {
    if (a === preferred) return -1;
    if (b === preferred) return 1;
    return bv.count - av.count;
  });
}

export function ProjectBentoCard({ project }: { project: ProjectCard }) {
  const { os } = useUserContext();
  const osEntries = orderOsBreakdown(project.osBreakdown, os);
  const mine = os ? project.osBreakdown[os] : undefined;

  return (
    <Link
      href={`/p/${project.slug}`}
      className="tile group relative flex min-h-48 flex-col gap-3 p-5 outline-none transition-[translate,filter,border-radius] duration-200 hover:-translate-y-0.5 hover:rounded-b-none hover:drop-shadow-[0_12px_18px_rgb(14_9_32/0.22)] focus-visible:rounded-b-none focus-visible:ring-2 focus-visible:ring-cta motion-reduce:transition-none"
    >
      <div className="flex items-start justify-between gap-2">
        <TypePill type={project.type} />
        <SecurityShield sti={project.sti} />
      </div>

      <div>
        <h3 className="text-lg leading-tight font-bold">{project.name}</h3>
        <p className="mt-0.5 text-sm text-ink/60">
          {project.gameTitle}
          {project.gameVersion && <span title="Targeted game version"> · {project.gameVersion}</span>}{" "}
          <span className="text-ink/40">· {project.gamePlatform}</span>
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <SentimentPill badge={project.sentiment} />
        {project.isFork && (
          <span className="pill border border-lineage text-ink" title="Fork of another indexed project">
            <ForkIcon size={11} /> Fork
          </span>
        )}
        {project.aiAssisted && project.aiAssistedSource && <AiTag source={project.aiAssistedSource} />}
        {mine && (
          <span className="pill bg-cta/30 text-ink" title={`Rating from ${osShort(os!)} reviewers`}>
            {osShort(os!)} {mine.avg.toFixed(1)}
          </span>
        )}
      </div>

      <div className="mt-auto flex items-end justify-between pt-1 text-xs text-ink/50">
        <span>{project.totalReviews} weighted reviews</span>
        <span className="font-mono text-sm font-bold text-ink tabular-nums" title="Composite Signal Score">
          {Math.round(project.signal)}
        </span>
      </div>

      {/* Out of flow so expanding never resizes the grid row; overlays the row below instead. */}
      <div className="absolute -inset-x-px top-full grid grid-rows-[0fr] transition-[grid-template-rows] duration-300 ease-out group-hover:grid-rows-[1fr] group-focus-visible:grid-rows-[1fr] motion-reduce:transition-none">
        <div className="min-h-0 overflow-hidden">
          <div className="rounded-b-tile border border-t-0 border-ink/8 bg-card px-5 pt-3 pb-5">
            <SignalTrend history={project.history} />
            <SignalComposition project={project} />
            {osEntries.length > 0 && (
              <div className="mt-3 flex flex-col gap-1.5">
                <OsShareBar entries={osEntries} className="h-1.5" />
                <p className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] text-ink/70">
                  {osEntries.map(([o, v], i) => (
                    <span key={o} className={`flex items-center gap-1 ${o === os ? "font-bold text-ink" : ""}`}>
                      <span aria-hidden className={`size-1.5 rounded-full ${osShade(i)}`} />
                      {osShort(o)} <span className="font-mono tabular-nums">{v.avg.toFixed(1)}</span>
                      <span className="opacity-60">({v.count})</span>
                    </span>
                  ))}
                </p>
              </div>
            )}
            {project.topTags.length > 0 && (
              <p className="mt-2 text-[11px] text-ink/60">{project.topTags.map(tagLabel).join(" · ")}</p>
            )}
          </div>
        </div>
      </div>
    </Link>
  );
}
