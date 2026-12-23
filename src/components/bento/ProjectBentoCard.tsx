"use client";

import Link from "next/link";
import type { TargetOs } from "@db/schema";
import type { ProjectCard } from "@/lib/queries";
import { osShort, tagLabel } from "@/lib/format";
import { useUserContext } from "@/components/providers/UserContextProvider";
import { ForkIcon } from "@/components/icons";
import { AiTag, MetricBar, SecurityShield, SentimentPill, TypePill } from "./Pills";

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
          {project.gameTitle} <span className="text-ink/40">· {project.gamePlatform}</span>
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <SentimentPill badge={project.sentiment} />
        {project.isFork && (
          <span className="pill border border-lineage text-ink" title="Fork of another indexed project">
            <ForkIcon size={11} /> Fork
          </span>
        )}
        {project.aiAssisted && <AiTag />}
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
            <div className="flex flex-col gap-1.5">
              <MetricBar label="Perf" value={project.performance} />
              <MetricBar label="Orig" value={project.originality} />
              <MetricBar label="Comp" value={project.completeness} />
              <MetricBar label="Setup" value={project.setupEase} />
            </div>
            {osEntries.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1">
                {osEntries.map(([o, v]) => (
                  <span
                    key={o}
                    className={`pill ${o === os ? "bg-ink text-card" : "bg-ink/5 text-ink/80"}`}
                  >
                    {osShort(o)} <span className="font-mono">{v.avg.toFixed(1)}</span>
                    <span className="opacity-60">({v.count})</span>
                  </span>
                ))}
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
