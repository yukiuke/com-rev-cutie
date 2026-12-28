import type { ProjectType } from "@db/schema";
import { sentimentTone, stiTone, TONE_PILL, typeLabel } from "@/lib/format";
import { ShieldIcon, SparkIcon } from "@/components/icons";

export function TypePill({ type, dark = false }: { type: ProjectType; dark?: boolean }) {
  return (
    <span className={`pill font-mono ${dark ? "bg-card/10 text-card" : "bg-ink text-card"}`}>
      [{typeLabel(type).toUpperCase()}]
    </span>
  );
}

export function SentimentPill({ badge }: { badge: string }) {
  return <span className={`pill ${TONE_PILL[sentimentTone(badge)]}`}>{badge}</span>;
}

export function SecurityShield({ sti, size = "sm" }: { sti: number; size?: "sm" | "lg" }) {
  const tone = stiTone(sti);
  const label = tone === "safe" ? "Trusted" : tone === "caution" ? "Caution" : "Unsafe";
  return (
    <span
      className={`pill ${TONE_PILL[tone]} ${size === "lg" ? "px-3 py-1 text-xs" : ""}`}
      title={`Security Trust Index ${Math.round(sti)}/100 (${label})`}
    >
      <ShieldIcon size={size === "lg" ? 14 : 12} />
      <span className="font-mono tabular-nums">{Math.round(sti)}</span>
      <span className="sr-only">Security Trust Index: {label}</span>
    </span>
  );
}

const AI_TAG_TITLE = {
  disclosed: "The submitter disclosed meaningful AI assistance.",
  staff_confirmed: "Staff confirmed a community report of meaningful AI assistance.",
} as const;

export function AiTag({ source }: { source: "disclosed" | "staff_confirmed" }) {
  return (
    <span className="pill bg-lineage text-ink" title={AI_TAG_TITLE[source]}>
      <SparkIcon size={11} /> AI-Assisted
    </span>
  );
}

export function MetricBar({
  label,
  value,
  dark = false,
}: {
  label: string;
  value: number;
  dark?: boolean;
}) {
  const pct = Math.max(0, Math.min(100, ((value - 1) / 4) * 100));
  return (
    <div className="grid grid-cols-[3rem_1fr_2rem] items-center gap-2 text-[11px] font-semibold">
      <span className={dark ? "text-card/70" : "text-ink/60"}>{label}</span>
      <span className={`h-1.5 overflow-hidden rounded-full ${dark ? "bg-card/15" : "bg-ink/10"}`}>
        <span
          className={`block h-full rounded-full ${dark ? "bg-safe" : "bg-cta"}`}
          style={{ width: `${pct}%` }}
        />
      </span>
      <span className="text-right font-mono tabular-nums">{value.toFixed(1)}</span>
    </div>
  );
}
