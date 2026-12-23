const W = 100;
const H = 40;
const PAD = 2;

export function CurvePlot({
  f,
  domain,
  range,
  label,
  markers = [],
  samples = 120,
  className = "h-10 w-full",
  strokeClassName = "stroke-safe",
  guideClassName = "stroke-card/25",
}: {
  f: (x: number) => number;
  domain: [number, number];
  range: [number, number];
  label: string;
  /** x values (in domain units) to mark with dashed vertical guides. */
  markers?: number[];
  samples?: number;
  className?: string;
  strokeClassName?: string;
  guideClassName?: string;
}) {
  const [x0, x1] = domain;
  const [y0, y1] = range;
  const sx = (x: number) => PAD + ((x - x0) / (x1 - x0)) * (W - 2 * PAD);
  const sy = (y: number) => H - PAD - ((y - y0) / (y1 - y0)) * (H - 2 * PAD);
  const d = Array.from({ length: samples + 1 }, (_, i) => {
    const x = x0 + ((x1 - x0) * i) / samples;
    return `${i === 0 ? "M" : "L"}${sx(x).toFixed(2)},${sy(f(x)).toFixed(2)}`;
  }).join(" ");
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={className}>
      <line x1={PAD} x2={W - PAD} y1={H - PAD} y2={H - PAD} vectorEffect="non-scaling-stroke" className={guideClassName} />
      {markers.map((m) => (
        <line
          key={m}
          x1={sx(m)}
          x2={sx(m)}
          y1={PAD}
          y2={H - PAD}
          strokeDasharray="2 2"
          vectorEffect="non-scaling-stroke"
          className={guideClassName}
        />
      ))}
      <path
        d={d}
        fill="none"
        strokeWidth={1.75}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        className={strokeClassName}
      />
    </svg>
  );
}
