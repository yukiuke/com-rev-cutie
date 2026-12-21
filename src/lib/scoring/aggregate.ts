import type { CpuArch, OsBreakdown, TargetOs, VerificationTier } from "@db/schema";
import {
  bayesianAverage,
  compositeSignalScore,
  round,
  sentimentBadge,
  type DimensionScores,
  type WeightedRating,
} from "./bayesian";
import { securityTrustIndex, type SecurityFlag, type SourceSignals } from "./securityIndex";
import { accountAgeDays, userTrustWeight, versionDecay } from "./weights";

export interface AggregateRelease {
  id: string;
  releasedAt: Date;
  isLatest: boolean;
  vtMaliciousCount: number | null;
}

export interface AggregateReview {
  userId: string;
  releaseId: string;
  os: TargetOs;
  arch: CpuArch;
  performanceScore: number;
  originalityScore: number;
  completenessScore: number;
  setupEaseScore: number;
  tags: string[];
  helpfulUpvotes: number;
  user: { tier: VerificationTier; accountCreatedAt: Date };
}

export interface AggregateInput extends SourceSignals {
  maintainerUserId: string | null;
  releases: readonly AggregateRelease[];
  reviews: readonly AggregateReview[];
  flags: readonly SecurityFlag[];
  now?: Date;
}

export interface ProjectSummary {
  totalReviews: number;
  weightedPerformance: number;
  weightedOriginality: number;
  weightedCompleteness: number;
  weightedSetupEase: number;
  securityTrustIndex: number;
  compositeSignalScore: number;
  sentimentBadge: string;
  topTags: string[];
  osBreakdown: OsBreakdown;
}

/** Number of releases published strictly after each release. */
export function releasesAfterMap(releases: readonly AggregateRelease[]): Map<string, number> {
  const times = releases.map((r) => r.releasedAt.getTime());
  return new Map(
    releases.map((r) => [r.id, times.filter((t) => t > r.releasedAt.getTime()).length]),
  );
}

export function aggregateProject(input: AggregateInput): ProjectSummary {
  const now = input.now ?? new Date();
  const decayByRelease = releasesAfterMap(input.releases);

  const perf: WeightedRating[] = [];
  const orig: WeightedRating[] = [];
  const comp: WeightedRating[] = [];
  const setup: WeightedRating[] = [];
  const tagWeights = new Map<string, number>();
  const osAcc = new Map<TargetOs, { sum: number; weight: number; count: number }>();

  for (const r of input.reviews) {
    const userInput = {
      tier: r.user.tier,
      accountAgeDays: accountAgeDays(r.user.accountCreatedAt, now),
      helpfulUpvotes: r.helpfulUpvotes,
      isProjectMaintainer: input.maintainerUserId !== null && r.userId === input.maintainerUserId,
    };
    const decay = versionDecay(decayByRelease.get(r.releaseId) ?? 0);
    const w = userTrustWeight(userInput) * decay;
    const wOrig = userTrustWeight({ ...userInput, boosted: true }) * decay;
    if (w <= 0) continue;

    perf.push({ weight: w, rating: r.performanceScore });
    orig.push({ weight: wOrig, rating: r.originalityScore });
    comp.push({ weight: w, rating: r.completenessScore });
    setup.push({ weight: w, rating: r.setupEaseScore });

    for (const tag of r.tags) tagWeights.set(tag, (tagWeights.get(tag) ?? 0) + w);

    const overall =
      (r.performanceScore + r.originalityScore + r.completenessScore + r.setupEaseScore) / 4;
    const acc = osAcc.get(r.os) ?? { sum: 0, weight: 0, count: 0 };
    acc.sum += overall * w;
    acc.weight += w;
    acc.count += 1;
    osAcc.set(r.os, acc);
  }

  const dims: DimensionScores = {
    performance: bayesianAverage(perf),
    originality: bayesianAverage(orig),
    completeness: bayesianAverage(comp),
    setupEase: bayesianAverage(setup),
  };

  const latest = input.releases.find((r) => r.isLatest) ?? null;
  const sti = securityTrustIndex({
    isOpenSource: input.isOpenSource,
    hasCiBuilds: input.hasCiBuilds,
    isAssetFree: input.isAssetFree,
    latestReleaseId: latest?.id ?? null,
    latestVtMaliciousCount: latest?.vtMaliciousCount,
    flags: input.flags,
  });
  const signal = compositeSignalScore(dims, sti);
  const totalReviews = perf.length;

  const osBreakdown: OsBreakdown = {};
  for (const [os, acc] of osAcc) {
    osBreakdown[os] = { avg: round(acc.sum / acc.weight, 1), count: acc.count };
  }

  const topTags = [...tagWeights.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([tag]) => tag);

  return {
    totalReviews,
    weightedPerformance: round(dims.performance, 2),
    weightedOriginality: round(dims.originality, 2),
    weightedCompleteness: round(dims.completeness, 2),
    weightedSetupEase: round(dims.setupEase, 2),
    securityTrustIndex: round(sti, 2),
    compositeSignalScore: round(signal, 2),
    sentimentBadge: sentimentBadge(signal, totalReviews),
    topTags,
    osBreakdown,
  };
}
