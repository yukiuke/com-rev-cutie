"use client";

import type { OsBreakdown, TargetOs } from "@db/schema";
import { osShort } from "@/lib/format";
import { useUserContext } from "@/components/providers/UserContextProvider";
import { orderOsBreakdown } from "@/components/bento/ProjectBentoCard";

const SEGMENT_SHADES = ["bg-ink", "bg-cta", "bg-lineage", "bg-ink/40", "bg-cta/50"];

export function OsBreakdownBar({ breakdown }: { breakdown: OsBreakdown }) {
  const { os } = useUserContext();
  const entries = orderOsBreakdown(breakdown, os);
  const total = entries.reduce((s, [, v]) => s + v.count, 0);

  return (
    <section className="tile flex flex-col gap-3 p-5 lg:col-span-2">
      <h2 className="text-sm font-bold tracking-wide text-ink/70 uppercase">OS compatibility</h2>
      {total === 0 ? (
        <p className="text-sm text-ink/60">No OS-tagged reviews yet.</p>
      ) : (
        <>
          <div className="flex h-3 overflow-hidden rounded-full bg-ink/10" role="img" aria-label="Share of reviews by OS">
            {entries.map(([o, v], i) => (
              <span
                key={o}
                className={SEGMENT_SHADES[i % SEGMENT_SHADES.length]}
                style={{ width: `${(v.count / total) * 100}%` }}
                title={`${osShort(o)}: ${v.count} reviews`}
              />
            ))}
          </div>
          <ul className="flex flex-col gap-1.5">
            {entries.map(([o, v], i) => (
              <li key={o} className="flex items-center justify-between gap-2 text-sm">
                <span className="flex items-center gap-2">
                  <span aria-hidden className={`size-2.5 rounded-full ${SEGMENT_SHADES[i % SEGMENT_SHADES.length]}`} />
                  <span className={o === os ? "font-bold" : ""}>{osShort(o as TargetOs)}</span>
                  {o === os && <span className="pill bg-cta/30 text-ink">Your OS</span>}
                </span>
                <span className="font-mono text-xs tabular-nums">
                  {v.avg.toFixed(1)} <span className="text-ink/50">({v.count})</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
