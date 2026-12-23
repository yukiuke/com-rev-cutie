/** Below this many real data points the UI shows "Collecting history" instead of a chart. */
export const MIN_HISTORY_POINTS = 2;

export interface DayPoint {
  /** UTC calendar day, `YYYY-MM-DD`. */
  day: string;
  value: number;
}

const DAY_MS = 86_400_000;

export function todayUtc(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** `days` consecutive UTC days, oldest first, ending at `today`. */
export function dailyWindow(days: number, today: string): string[] {
  const end = Date.parse(`${today}T00:00:00Z`);
  return Array.from({ length: days }, (_, i) => new Date(end - (days - 1 - i) * DAY_MS).toISOString().slice(0, 10));
}

/**
 * Expands sparse daily snapshots into exactly `days` values ending at `today`.
 * Days without a row carry the previous value forward (no recalculation means no change);
 * days before the first known snapshot are `null`. A point older than the window seeds the start.
 */
export function fillDailySeries(points: DayPoint[], days: number, today: string): (number | null)[] {
  const sorted = [...points].sort((a, b) => a.day.localeCompare(b.day));
  const out: (number | null)[] = [];
  let i = 0;
  let current: number | null = null;
  for (const day of dailyWindow(days, today)) {
    while (i < sorted.length && sorted[i]!.day <= day) current = sorted[i++]!.value;
    out.push(current);
  }
  return out;
}

export function countPoints(values: (number | null)[]): number {
  return values.reduce<number>((n, v) => (v === null ? n : n + 1), 0);
}

export function seriesDelta(values: (number | null)[]): { first: number; last: number; delta: number } | null {
  const known = values.filter((v): v is number => v !== null);
  if (known.length < MIN_HISTORY_POINTS) return null;
  const first = known[0]!;
  const last = known.at(-1)!;
  return { first, last, delta: last - first };
}

/** `+3`, `−5`, or `±0`, rounded to whole points. */
export function formatDelta(delta: number): string {
  const r = Math.round(delta);
  if (r === 0) return "±0";
  return r > 0 ? `+${r}` : `−${Math.abs(r)}`;
}
