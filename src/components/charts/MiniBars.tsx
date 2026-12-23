const BAR = 10;
const GAP = 2;
const H = 40;

export function MiniBars({
  values,
  label,
  barClassName,
  guides = [],
  className = "h-10 w-full",
  baseClassName = "fill-current opacity-20",
  guideClassName = "stroke-current opacity-30",
}: {
  values: number[];
  label: string;
  barClassName: (index: number) => string;
  /** Vertical guide lines at fractions (0-1) of the x axis. */
  guides?: number[];
  className?: string;
  baseClassName?: string;
  guideClassName?: string;
}) {
  const max = Math.max(1, ...values);
  const width = values.length * (BAR + GAP) - GAP;
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${width} ${H}`} preserveAspectRatio="none" className={className}>
      <rect x={0} y={H - 1} width={width} height={1} className={baseClassName} />
      {values.map((v, i) => {
        const h = v > 0 ? Math.max(2, (v / max) * (H - 2)) : 0;
        return <rect key={i} x={i * (BAR + GAP)} y={H - 1 - h} width={BAR} height={h} rx={1.5} className={barClassName(i)} />;
      })}
      {guides.map((g) => {
        const x = g * (width + GAP) - GAP / 2;
        return (
          <line
            key={g}
            x1={x}
            x2={x}
            y1={0}
            y2={H}
            strokeDasharray="2 2"
            vectorEffect="non-scaling-stroke"
            className={guideClassName}
          />
        );
      })}
    </svg>
  );
}
