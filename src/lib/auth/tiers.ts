import type { VerificationTier } from "@db/schema";

export const TIER_ORDER: readonly VerificationTier[] = [
  "tier_0_unverified",
  "tier_1_community",
  "tier_2_developer",
  "tier_3_maintainer",
];

export function tierRank(tier: VerificationTier): number {
  return TIER_ORDER.indexOf(tier);
}

export function maxTier(a: VerificationTier, b: VerificationTier): VerificationTier {
  return tierRank(a) >= tierRank(b) ? a : b;
}

export function atLeast(tier: VerificationTier, min: VerificationTier): boolean {
  return tierRank(tier) >= tierRank(min);
}
