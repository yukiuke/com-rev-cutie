import type { SecurityFlagStatus } from "@db/schema";

export interface SourceSignals {
  isOpenSource: boolean;
  hasCiBuilds: boolean;
  isAssetFree: boolean;
}

/** 40 base + 20 open source + 10 CI + 5 asset-free (max 75). */
export function sourceBaseline(s: SourceSignals): number {
  return 40 + (s.isOpenSource ? 20 : 0) + (s.hasCiBuilds ? 10 : 0) + (s.isAssetFree ? 5 : 0);
}

export type VtVerdict = "unscanned" | "clean" | "heuristic" | "detected";

export function vtVerdict(maliciousCount: number | null | undefined): VtVerdict {
  if (maliciousCount == null) return "unscanned";
  if (maliciousCount === 0) return "clean";
  if (maliciousCount <= 3) return "heuristic";
  return "detected";
}

/** +25 clean, 0 for 1-3 heuristic hits (or unscanned), -10 per hit above 3 capped at -30. */
export function vtModifier(maliciousCount: number | null | undefined): number {
  switch (vtVerdict(maliciousCount)) {
    case "clean":
      return 25;
    case "detected":
      return Math.max(-30, -10 * ((maliciousCount as number) - 3));
    default:
      return 0;
  }
}

export interface SecurityFlag {
  releaseId: string;
  status: SecurityFlagStatus;
  reviewerWeight: number;
}

/** Sum of 50 * reviewer_weight for each verified threat on the current latest release. */
export function flagPenalty(flags: readonly SecurityFlag[], latestReleaseId: string | null): number {
  if (!latestReleaseId) return 0;
  return flags
    .filter((f) => f.status === "verified_threat" && f.releaseId === latestReleaseId)
    .reduce((sum, f) => sum + 50 * f.reviewerWeight, 0);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export interface SecurityIndexInput extends SourceSignals {
  latestReleaseId: string | null;
  latestVtMaliciousCount: number | null | undefined;
  flags: readonly SecurityFlag[];
}

export function securityTrustIndex(input: SecurityIndexInput): number {
  return clamp(
    sourceBaseline(input) +
      vtModifier(input.latestVtMaliciousCount) -
      flagPenalty(input.flags, input.latestReleaseId),
    0,
    100,
  );
}

/**
 * Status transition applied when a new release is published: open flags on
 * earlier releases become `resolved_in_newer_release`.
 */
export function resolveFlagsForNewRelease<T extends SecurityFlag>(
  flags: readonly T[],
  newReleaseId: string,
): T[] {
  return flags.map((f) =>
    f.releaseId !== newReleaseId &&
    (f.status === "pending_verification" || f.status === "verified_threat")
      ? { ...f, status: "resolved_in_newer_release" as const }
      : f,
  );
}
