"use client";

import { useState } from "react";
import type { ScoreHistory } from "@/lib/queries";
import { countPoints, formatDelta, MIN_HISTORY_POINTS, seriesDelta } from "@/lib/scoring/history";
import { SPARK_H, Sparkline, sparkY } from "@/components/charts/Sparkline";

const RANGES = [
  { days: 30, label: "30d", phrase: "30 days" },
  { days: 90, label: "90d", phrase: "90 days" },
  { days: 365, label: "1y", phrase: "a year" },
] as const;

/** Security gate thresholds from `securityGate()`: below 60 halves the signal, below 30 cuts it to 10%. */
const GATE_LINES = [30, 60];
const Y_TICKS = [0, 50, 100];
const DOMAIN: [number, number] = [0, 100];

const pct = (v: number) => `${(sparkY(v, DOMAIN) / SPARK_H) * 100}%`;

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const formatDay = (day: string) => dateFmt.format(new Date(`${day}T00:00:00Z`));

function describe(name: string, values: (number | null)[], suffix = ""): string {
  const change = seriesDelta(values);
  return change ? `${name} ${Math.round(change.last)} (${formatDelta(change.delta)}${suffix})` : `${name} —`;
}

export function ScoreHistoryPanel({ history }: { history: ScoreHistory }) {
  const [days, setDays] = useState<number>(90);
  const range = RANGES.find((r) => r.days === days)!;
  const signal = history.signal.slice(-days);
  const sti = history.sti.slice(-days);
  const window = history.days.slice(-days);
  const empty = countPoints(history.signal) < MIN_HISTORY_POINTS;
  const signalChange = seriesDelta(signal);
  const stiChange = seriesDelta(sti);

  return (
    <section className="tile flex flex-col gap-3 p-5 lg:col-span-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold tracking-wide text-ink/70 uppercase">Score history</h2>
        {!empty && (
          <div className="flex gap-1.5" role="group" aria-label="History range">
            {RANGES.map((r) => (
              <button
                key={r.days}
                type="button"
                aria-pressed={r.days === days}
                onClick={() => setDays(r.days)}
                className={`pill cursor-pointer border transition ${
                  r.days === days ? "border-ink bg-ink text-card" : "border-ink/10 bg-card text-ink/70 hover:border-cta"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {empty ? (
        <p className="text-sm text-ink/60">
          Collecting history. Scores are snapshotted each day the project is recalculated.
        </p>
      ) : (
        <>
          <div className="tile-dark flex flex-col gap-2 p-4">
            <div className="flex gap-2">
              <div aria-hidden className="relative w-6 shrink-0 text-right font-mono text-[10px] text-card/40">
                {Y_TICKS.map((t) => (
                  <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: pct(t) }}>
                    {t}
                  </span>
                ))}
              </div>
              <div className="relative h-40 min-w-0 flex-1">
                <svg
                  aria-hidden
                  viewBox={`0 0 100 ${SPARK_H}`}
                  preserveAspectRatio="none"
                  className="absolute inset-0 h-full w-full"
                >
                  {GATE_LINES.map((g) => (
                    <line
                      key={g}
                      x1={0}
                      x2={100}
                      y1={sparkY(g, DOMAIN)}
                      y2={sparkY(g, DOMAIN)}
                      strokeDasharray="3 4"
                      vectorEffect="non-scaling-stroke"
                      className="stroke-card/20"
                    />
                  ))}
                </svg>
                <Sparkline
                  values={signal}
                  domain={DOMAIN}
                  endDot
                  strokeWidth={2}
                  className="absolute inset-0 h-full w-full"
                  strokeClassName="stroke-safe"
                  fillClassName="fill-safe/10"
                  label={`Composite signal over ${range.phrase}${
                    signalChange ? `: ${Math.round(signalChange.first)} to ${Math.round(signalChange.last)}` : ""
                  }`}
                />
                <Sparkline
                  values={sti}
                  domain={DOMAIN}
                  strokeWidth={1}
                  className="absolute inset-0 h-full w-full"
                  strokeClassName="stroke-cta"
                  fillClassName="fill-none"
                  label={`Security Trust Index over ${range.phrase}${
                    stiChange ? `: ${Math.round(stiChange.first)} to ${Math.round(stiChange.last)}` : ""
                  }`}
                />
              </div>
            </div>
            <div className="ml-8 flex justify-between font-mono text-[10px] text-card/40">
              <span>{formatDay(window[0]!)}</span>
              <span>{formatDay(window.at(-1)!)}</span>
            </div>
            <ul className="ml-8 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-card/70">
              <li className="flex items-center gap-1.5">
                <span aria-hidden className="h-0.5 w-3 rounded-full bg-safe" /> Signal
              </li>
              <li className="flex items-center gap-1.5">
                <span aria-hidden className="h-px w-3 bg-cta" /> Trust index
              </li>
              <li className="flex items-center gap-1.5">
                <span aria-hidden className="w-3 border-t border-dashed border-card/30" /> Security gates (30 / 60)
              </li>
            </ul>
          </div>
          <p className="text-sm text-ink/70">
            {describe("Signal", signal, ` over ${range.phrase}`)} · {describe("Trust", sti)}
          </p>
        </>
      )}
    </section>
  );
}
