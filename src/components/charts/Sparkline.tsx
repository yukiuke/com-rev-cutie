const W = 100;
export const SPARK_H = 30;

/** Y coordinate (in the 0..SPARK_H viewBox) for `v` within `domain`. */
export function sparkY(v: number, [lo, hi]: [number, number]): number {
  const span = hi > lo ? hi - lo : 1;
  return SPARK_H - 1 - ((v - lo) / span) * (SPARK_H - 2);
}

export function Sparkline({
  values,
  label,
  className = "h-8 w-full",
  strokeClassName = "stroke-cta",
  fillClassName = "fill-cta/20",
  domain,
  endDot = false,
  strokeWidth = 1.5,
}: {
  /** `null` breaks the line into separate segments. */
  values: (number | null)[];
  label: string;
  className?: string;
  strokeClassName?: string;
  fillClassName?: string;
  /** Fixed y-range; defaults to `[0, max(values)]`. */
  domain?: [number, number];
  endDot?: boolean;
  strokeWidth?: number;
}) {
  const known = values.filter((v): v is number => v !== null);
  const range = domain ?? [0, Math.max(1, ...known)];
  const step = values.length > 1 ? W / (values.length - 1) : 0;
  const point = (v: number, i: number) => ({ x: i * step, y: sparkY(v, range) });

  const segments: { x: number; y: number }[][] = [];
  let run: { x: number; y: number }[] = [];
  values.forEach((v, i) => {
    if (v === null) {
      if (run.length) segments.push(run);
      run = [];
    } else run.push(point(v, i));
  });
  if (run.length) segments.push(run);

  const lastIndex = values.findLastIndex((v) => v !== null);
  const last = lastIndex >= 0 ? point(values[lastIndex]!, lastIndex) : null;
  const fmt = (pts: { x: number; y: number }[]) => pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${W} ${SPARK_H}`}
      preserveAspectRatio="none"
      className={className}
    >
      {segments
        .filter((seg) => seg.length > 1)
        .map((seg) => (
          <g key={seg[0]!.x}>
            <polygon
              points={`${seg[0]!.x.toFixed(2)},${SPARK_H} ${fmt(seg)} ${seg.at(-1)!.x.toFixed(2)},${SPARK_H}`}
              className={`${fillClassName} stroke-none`}
            />
            <polyline
              points={fmt(seg)}
              fill="none"
              strokeWidth={strokeWidth}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              className={strokeClassName}
            />
          </g>
        ))}
      {endDot && last && (
        // Zero-length round-capped line: stays circular under preserveAspectRatio="none".
        <line
          x1={last.x}
          y1={last.y}
          x2={last.x}
          y2={last.y}
          strokeWidth={strokeWidth * 3}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          className={strokeClassName}
        />
      )}
    </svg>
  );
}
