import type { TargetOs } from "@db/schema";
import { osShort } from "@/lib/format";
import { SegmentedBar } from "./SegmentedBar";

export const OS_SHADES = ["bg-ink", "bg-cta", "bg-lineage", "bg-ink/40", "bg-cta/50"];

export const osShade = (index: number) => OS_SHADES[index % OS_SHADES.length]!;

export function OsShareBar({
  entries,
  className = "h-3",
}: {
  entries: [TargetOs, { avg: number; count: number }][];
  className?: string;
}) {
  return (
    <SegmentedBar
      label="Share of reviews by OS"
      className={className}
      segments={entries.map(([o, v], i) => ({
        key: o,
        value: v.count,
        className: osShade(i),
        label: `${osShort(o)}: ${v.count} reviews`,
      }))}
    />
  );
}
