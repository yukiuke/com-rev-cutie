import type { SecurityFlagStatus } from "@db/schema";
import { TONE_PILL, type Tone } from "@/lib/format";

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Flattens Next's searchParams to single strings for Zod parsing. */
export async function flatParams(sp: SearchParams): Promise<Record<string, string>> {
  const raw = await sp;
  return Object.fromEntries(
    Object.entries(raw).flatMap(([k, v]) => (v === undefined ? [] : [[k, Array.isArray(v) ? (v[0] ?? "") : v]])),
  );
}

const dtf = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
export const fmtDateTime = (d: Date | string | null | undefined) => (d ? `${dtf.format(new Date(d))} UTC` : "—");

export const REPORT_STATUS: Record<SecurityFlagStatus, { label: string; tone: Tone }> = {
  pending_verification: { label: "Pending", tone: "caution" },
  verified_threat: { label: "Verified threat", tone: "danger" },
  resolved_in_newer_release: { label: "Resolved", tone: "safe" },
  false_positive: { label: "False positive", tone: "neutral" },
};

export const pill = (tone: Tone) => `pill ${TONE_PILL[tone]}`;

export function banLabel(ban: { active: boolean; expiresAt: Date | string | null }) {
  if (!ban.active) return null;
  return ban.expiresAt ? `Banned until ${fmtDateTime(ban.expiresAt)}` : "Banned permanently";
}
