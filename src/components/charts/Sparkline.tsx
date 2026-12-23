const W = 100;
const H = 30;

export function Sparkline({
  values,
  label,
  className = "h-8 w-full",
  strokeClassName = "stroke-cta",
  fillClassName = "fill-cta/20",
}: {
  values: number[];
  label: string;
  className?: string;
  strokeClassName?: string;
  fillClassName?: string;
}) {
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? W / (values.length - 1) : 0;
  const pts = values.map((v, i) => `${(i * step).toFixed(2)},${(H - 1 - (v / max) * (H - 2)).toFixed(2)}`);
  const line = pts.join(" ");
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={className}>
      {values.length > 1 && (
        <>
          <polygon points={`0,${H} ${line} ${W},${H}`} className={`${fillClassName} stroke-none`} />
          <polyline
            points={line}
            fill="none"
            strokeWidth={1.5}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            className={strokeClassName}
          />
        </>
      )}
    </svg>
  );
}
