export const PRIOR_MEAN = 3.2;
export const CONFIDENCE_WEIGHT = 5.0;

export interface WeightedRating {
  weight: number;
  rating: number;
}

/** S = (C * mu0 + sum(W_i * r_i)) / (C + sum(W_i)) */
export function bayesianAverage(
  samples: readonly WeightedRating[],
  prior: number = PRIOR_MEAN,
  confidence: number = CONFIDENCE_WEIGHT,
): number {
  let weightedSum = 0;
  let weightTotal = 0;
  for (const { weight, rating } of samples) {
    if (!(weight > 0)) continue;
    weightedSum += weight * rating;
    weightTotal += weight;
  }
  return (confidence * prior + weightedSum) / (confidence + weightTotal);
}

export interface DimensionScores {
  performance: number;
  originality: number;
  completeness: number;
  setupEase: number;
}

export function securityGate(sti: number): number {
  if (sti >= 60) return 1.0;
  if (sti >= 30) return 0.5;
  return 0.1;
}

export const LOW_ORIGINALITY_THRESHOLD = 2.5;

export function slopDampener(originality: number): number {
  return originality < LOW_ORIGINALITY_THRESHOLD ? 0.65 : 1.0;
}

/** Signal = (0.35 P + 0.30 O + 0.25 C + 0.10 S) * 20 * M_security * M_slop */
export function compositeSignalScore(s: DimensionScores, sti: number): number {
  const blended =
    0.35 * s.performance + 0.3 * s.originality + 0.25 * s.completeness + 0.1 * s.setupEase;
  return blended * 20 * securityGate(sti) * slopDampener(s.originality);
}

export function sentimentBadge(signal: number, totalReviews: number): string {
  if (totalReviews === 0) return "Unrated";
  if (signal >= 85) return "Overwhelmingly Positive";
  if (signal >= 72) return "Very Positive";
  if (signal >= 60) return "Positive";
  if (signal >= 45) return "Mixed";
  if (signal >= 30) return "Negative";
  return "Overwhelmingly Negative";
}

export function round(value: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}
