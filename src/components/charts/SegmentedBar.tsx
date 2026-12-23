export interface Segment {
  key: string;
  value: number;
  className: string;
  /** Tooltip, and the accessible name when the segment is a button. */
  label: string;
  onClick?: () => void;
  /** Portion of this segment (0-1) painted with innerClassName, anchored left. */
  inner?: { fraction: number; className: string };
}

export function SegmentedBar({
  segments,
  label,
  max,
  className = "h-2",
  trackClassName = "bg-ink/10",
}: {
  segments: Segment[];
  label: string;
  /** Full-scale value; defaults to the segment total so the bar is always full. */
  max?: number;
  className?: string;
  trackClassName?: string;
}) {
  const total = max ?? segments.reduce((s, x) => s + x.value, 0);
  const interactive = segments.some((s) => s.onClick);
  return (
    <div
      role={interactive ? "group" : "img"}
      aria-label={label}
      className={`flex w-full overflow-hidden rounded-full ${trackClassName} ${className}`}
    >
      {total > 0 &&
        segments.map((s) => {
          if (s.value <= 0) return null;
          const style = { width: `${(s.value / total) * 100}%` };
          const body = s.inner && s.inner.fraction > 0 && (
            <span
              aria-hidden
              className={`block h-full ${s.inner.className}`}
              style={{ width: `${Math.min(1, s.inner.fraction) * 100}%` }}
            />
          );
          return s.onClick ? (
            <button
              key={s.key}
              type="button"
              onClick={s.onClick}
              title={s.label}
              aria-label={s.label}
              className={`block h-full cursor-pointer outline-none transition-[filter] hover:brightness-110 focus-visible:ring-2 focus-visible:ring-cta focus-visible:ring-inset ${s.className}`}
              style={style}
            >
              {body}
            </button>
          ) : (
            <span key={s.key} title={s.label} className={`block h-full ${s.className}`} style={style}>
              {body}
            </span>
          );
        })}
    </div>
  );
}
