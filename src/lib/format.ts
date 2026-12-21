import type { TargetOs, VerificationTier } from "@db/schema";
import { OS_SHORT, TAG_LABELS, TYPE_LABELS } from "@/lib/constants";

export type Tone = "safe" | "caution" | "danger" | "neutral";

export function stiTone(sti: number): Tone {
  if (sti >= 60) return "safe";
  if (sti >= 30) return "caution";
  return "danger";
}

export function sentimentTone(badge: string): Tone {
  if (badge.includes("Positive")) return "safe";
  if (badge === "Mixed") return "caution";
  if (badge.includes("Negative")) return "danger";
  return "neutral";
}

/** Pill classes for light surfaces: safe-signal mint is only ever a background behind ink text. */
export const TONE_PILL: Record<Tone, string> = {
  safe: "bg-safe text-ink",
  caution: "bg-lineage text-ink",
  danger: "bg-ink text-card",
  neutral: "bg-ink/10 text-ink",
};

export const TIER_LABEL: Record<VerificationTier, string> = {
  tier_0_unverified: "Unverified",
  tier_1_community: "Community",
  tier_2_developer: "Developer",
  tier_3_maintainer: "Maintainer",
};

export const typeLabel = (t: keyof typeof TYPE_LABELS) => TYPE_LABELS[t];
export const osShort = (os: TargetOs) => OS_SHORT[os];
export const tagLabel = (tag: string) => TAG_LABELS[tag as keyof typeof TAG_LABELS] ?? tag;

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export function relativeTime(date: Date | string | null | undefined, now = Date.now()): string {
  if (!date) return "unknown";
  const diffSec = (new Date(date).getTime() - now) / 1000;
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31_536_000],
    ["month", 2_592_000],
    ["week", 604_800],
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ];
  for (const [unit, sec] of units) {
    if (Math.abs(diffSec) >= sec) return rtf.format(Math.round(diffSec / sec), unit);
  }
  return "just now";
}

export const fmt1 = (n: number) => n.toFixed(1);
export const shortHash = (h: string | null) => (h ? `${h.slice(0, 8)}…${h.slice(-6)}` : "—");
