import type { VerificationTier } from "@db/schema";

export const TIER_MULTIPLIER: Record<VerificationTier, number> = {
  tier_0_unverified: 0.4,
  tier_1_community: 1.0,
  tier_2_developer: 1.6,
  tier_3_maintainer: 1.6,
};

/** Developer/maintainer multiplier used for originality and security report weights. */
export const BOOSTED_TIER_MULTIPLIER: Record<VerificationTier, number> = {
  ...TIER_MULTIPLIER,
  tier_2_developer: 2.0,
  tier_3_maintainer: 2.0,
};

export const ACCOUNT_AGE_RAMP_DAYS = 180;
export const HELPFULNESS_CAP = 0.25;
export const VERSION_DECAY_LAMBDA = 0.35;

const MS_PER_DAY = 86_400_000;

export function accountAgeDays(createdAt: Date, now: Date = new Date()): number {
  return Math.max(0, (now.getTime() - createdAt.getTime()) / MS_PER_DAY);
}

/** A = min(1, 0.5 + 0.5 * age / 180) */
export function accountAgeFactor(ageDays: number): number {
  return Math.min(1, 0.5 + 0.5 * (Math.max(0, ageDays) / ACCOUNT_AGE_RAMP_DAYS));
}

/** H = min(0.25, 0.05 * ln(1 + upvotes)) */
export function helpfulnessBonus(helpfulUpvotes: number): number {
  return Math.min(HELPFULNESS_CAP, 0.05 * Math.log(1 + Math.max(0, helpfulUpvotes)));
}

export interface UserWeightInput {
  tier: VerificationTier;
  accountAgeDays: number;
  helpfulUpvotes?: number;
  isProjectMaintainer: boolean;
  boosted?: boolean;
}

/** W_user = T * A + H, or 0 for the project's own maintainer. */
export function userTrustWeight(input: UserWeightInput): number {
  if (input.isProjectMaintainer) return 0;
  const table = input.boosted ? BOOSTED_TIER_MULTIPLIER : TIER_MULTIPLIER;
  return (
    table[input.tier] * accountAgeFactor(input.accountAgeDays) +
    helpfulnessBonus(input.helpfulUpvotes ?? 0)
  );
}

/** W_version = e^(-0.35 * releasesPublishedAfter) */
export function versionDecay(releasesPublishedAfter: number): number {
  return Math.exp(-VERSION_DECAY_LAMBDA * Math.max(0, releasesPublishedAfter));
}

export function reviewWeight(user: UserWeightInput, releasesPublishedAfter: number): number {
  return userTrustWeight(user) * versionDecay(releasesPublishedAfter);
}

/** Rounds to the NUMERIC(4,3) precision used by `base_weight` / `reviewer_weight`. */
export function toStoredWeight(weight: number): number {
  return Math.min(9.999, Math.round(weight * 1000) / 1000);
}
