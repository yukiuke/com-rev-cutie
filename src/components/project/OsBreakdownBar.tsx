"use client";

import type { OsBreakdown, TargetOs } from "@db/schema";
import { osShort } from "@/lib/format";
import { useUserContext } from "@/components/providers/UserContextProvider";
import { orderOsBreakdown } from "@/components/bento/ProjectBentoCard";
import { osShade, OsShareBar } from "@/components/charts/OsShareBar";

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
          <OsShareBar entries={entries} />
          <ul className="flex flex-col gap-1.5">
            {entries.map(([o, v], i) => (
              <li key={o} className="flex items-center justify-between gap-2 text-sm">
                <span className="flex items-center gap-2">
                  <span aria-hidden className={`size-2.5 rounded-full ${osShade(i)}`} />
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
