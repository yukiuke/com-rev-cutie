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

export const SIGNAL_WEIGHTS: Readonly<DimensionScores> = {
  performance: 0.35,
  originality: 0.3,
  completeness: 0.25,
  setupEase: 0.1,
};

const DIMENSIONS = Object.keys(SIGNAL_WEIGHTS) as (keyof DimensionScores)[];

/** Signal = (0.35 P + 0.30 O + 0.25 C + 0.10 S) * 20 * M_security * M_slop */
export function compositeSignalScore(s: DimensionScores, sti: number): number {
  const blended = DIMENSIONS.reduce((sum, d) => sum + SIGNAL_WEIGHTS[d] * s[d], 0);
  return blended * 20 * securityGate(sti) * slopDampener(s.originality);
}

export interface SignalBreakdown {
  contributions: DimensionScores;
  /** Points removed by the security gate and low-originality dampener. */
  lost: number;
}

/** Per-dimension share of the composite signal; contributions sum to compositeSignalScore. */
export function signalBreakdown(s: DimensionScores, sti: number): SignalBreakdown {
  const multiplier = securityGate(sti) * slopDampener(s.originality);
  const contributions = {} as DimensionScores;
  let raw = 0;
  for (const d of DIMENSIONS) {
    const points = SIGNAL_WEIGHTS[d] * s[d] * 20;
    raw += points;
    contributions[d] = points * multiplier;
  }
  return { contributions, lost: raw * (1 - multiplier) };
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
