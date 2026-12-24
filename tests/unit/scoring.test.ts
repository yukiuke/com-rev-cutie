import { describe, expect, it } from "vitest";
import {
  accountAgeFactor,
  helpfulnessBonus,
  reviewWeight,
  userTrustWeight,
  versionDecay,
} from "@/lib/scoring/weights";
import {
  bayesianAverage,
  compositeSignalScore,
  CONFIDENCE_WEIGHT,
  PRIOR_MEAN,
  securityGate,
  sentimentBadge,
  SIGNAL_WEIGHTS,
  signalBreakdown,
  slopDampener,
} from "@/lib/scoring/bayesian";
import {
  flagPenalty,
  threatsClearedByCleanScan,
  securityTrustIndex,
  sourceBaseline,
  vtModifier,
  vtVerdict,
  type SecurityFlag,
} from "@/lib/scoring/securityIndex";
import { aggregateProject, releasesAfterMap, type AggregateReview } from "@/lib/scoring/aggregate";

const veteran = { accountAgeDays: 365, helpfulUpvotes: 0, isProjectMaintainer: false } as const;

describe("user trust weight", () => {
  it("applies tier multipliers for mature accounts", () => {
    expect(userTrustWeight({ ...veteran, tier: "tier_0_unverified" })).toBeCloseTo(0.4);
    expect(userTrustWeight({ ...veteran, tier: "tier_1_community" })).toBeCloseTo(1.0);
    expect(userTrustWeight({ ...veteran, tier: "tier_2_developer" })).toBeCloseTo(1.6);
    expect(userTrustWeight({ ...veteran, tier: "tier_3_maintainer" })).toBeCloseTo(1.6);
  });

  it("boosts developer/maintainer tiers to 2.0 for originality and security weights", () => {
    expect(userTrustWeight({ ...veteran, tier: "tier_2_developer", boosted: true })).toBeCloseTo(2.0);
    expect(userTrustWeight({ ...veteran, tier: "tier_1_community", boosted: true })).toBeCloseTo(1.0);
  });

  it("zero-weights the project's own maintainer regardless of tier or upvotes", () => {
    expect(
      userTrustWeight({
        tier: "tier_3_maintainer",
        accountAgeDays: 5000,
        helpfulUpvotes: 10_000,
        isProjectMaintainer: true,
        boosted: true,
      }),
    ).toBe(0);
  });

  it("dampens brand-new accounts to half weight and ramps to full at 180 days", () => {
    expect(accountAgeFactor(0)).toBe(0.5);
    expect(accountAgeFactor(90)).toBeCloseTo(0.75);
    expect(accountAgeFactor(180)).toBe(1);
    expect(accountAgeFactor(10_000)).toBe(1);
    expect(accountAgeFactor(-5)).toBe(0.5);
  });

  it("caps the helpfulness bonus at +0.25", () => {
    expect(helpfulnessBonus(0)).toBe(0);
    expect(helpfulnessBonus(10)).toBeCloseTo(0.05 * Math.log(11));
    expect(helpfulnessBonus(1e9)).toBe(0.25);
  });

  it("combines as T * A + H", () => {
    const w = userTrustWeight({
      tier: "tier_1_community",
      accountAgeDays: 0,
      helpfulUpvotes: 20,
      isProjectMaintainer: false,
    });
    expect(w).toBeCloseTo(1.0 * 0.5 + 0.05 * Math.log(21));
  });
});

describe("version decay", () => {
  it("is 1 for the latest release and decays by e^-0.35 per newer release", () => {
    expect(versionDecay(0)).toBe(1);
    expect(versionDecay(1)).toBeCloseTo(Math.exp(-0.35));
    expect(versionDecay(3)).toBeCloseTo(Math.exp(-1.05));
    expect(versionDecay(-2)).toBe(1);
  });

  it("multiplies into the review weight", () => {
    const w = reviewWeight({ ...veteran, tier: "tier_2_developer" }, 2);
    expect(w).toBeCloseTo(1.6 * Math.exp(-0.7));
  });

  it("counts only releases published strictly after each release", () => {
    const d = (n: number) => new Date(2026, 0, n);
    const map = releasesAfterMap([
      { id: "a", releasedAt: d(1), isLatest: false, vtMaliciousCount: 0 },
      { id: "b", releasedAt: d(5), isLatest: false, vtMaliciousCount: 0 },
      { id: "c", releasedAt: d(9), isLatest: true, vtMaliciousCount: 0 },
    ]);
    expect([map.get("a"), map.get("b"), map.get("c")]).toEqual([2, 1, 0]);
  });
});

describe("bayesian smoothing", () => {
  it("returns the prior when there are no reviews", () => {
    expect(bayesianAverage([])).toBe(PRIOR_MEAN);
  });

  it("pulls a single 5-star review toward the prior", () => {
    const s = bayesianAverage([{ weight: 1, rating: 5 }]);
    expect(s).toBeCloseTo((CONFIDENCE_WEIGHT * 3.2 + 5) / (CONFIDENCE_WEIGHT + 1));
    expect(s).toBeGreaterThan(3.2);
    expect(s).toBeLessThan(5);
  });

  it("converges on the sample mean with heavy weight", () => {
    const samples = Array.from({ length: 500 }, () => ({ weight: 2, rating: 4.5 }));
    expect(bayesianAverage(samples)).toBeCloseTo(4.5, 1);
  });

  it("ignores zero-weight (self) reviews entirely", () => {
    const withSelf = bayesianAverage([
      { weight: 1, rating: 3 },
      { weight: 0, rating: 5 },
    ]);
    expect(withSelf).toBe(bayesianAverage([{ weight: 1, rating: 3 }]));
  });
});

describe("composite signal score", () => {
  const strong = { performance: 4.5, originality: 4.5, completeness: 4.5, setupEase: 4.5 };

  it("scales the blended 1-5 score to 0-100", () => {
    expect(compositeSignalScore(strong, 90)).toBeCloseTo(90);
  });

  it("gates on security trust index tiers", () => {
    expect(securityGate(60)).toBe(1);
    expect(securityGate(59.99)).toBe(0.5);
    expect(securityGate(30)).toBe(0.5);
    expect(securityGate(29.99)).toBe(0.1);
    expect(compositeSignalScore(strong, 10)).toBeCloseTo(9);
  });

  it("dampens low-originality projects by 0.65", () => {
    expect(slopDampener(2.49)).toBe(0.65);
    expect(slopDampener(2.5)).toBe(1);
    const sloppy = { ...strong, originality: 2.0 };
    const blended = 0.35 * 4.5 + 0.3 * 2.0 + 0.25 * 4.5 + 0.1 * 4.5;
    expect(compositeSignalScore(sloppy, 90)).toBeCloseTo(blended * 20 * 0.65);
  });

  it("labels sentiment, with Unrated for zero reviews", () => {
    expect(sentimentBadge(95, 0)).toBe("Unrated");
    expect(sentimentBadge(90, 3)).toBe("Overwhelmingly Positive");
    expect(sentimentBadge(50, 3)).toBe("Mixed");
    expect(sentimentBadge(5, 3)).toBe("Overwhelmingly Negative");
  });
});

describe("signal breakdown", () => {
  const dims = { performance: 4.1, originality: 3.9, completeness: 3.7, setupEase: 3.7 };
  const sum = (b: ReturnType<typeof signalBreakdown>) =>
    Object.values(b.contributions).reduce((s, v) => s + v, 0);

  it("weights each dimension and sums to the composite score", () => {
    const b = signalBreakdown(dims, 90);
    expect(b.contributions.performance).toBeCloseTo(SIGNAL_WEIGHTS.performance * 4.1 * 20);
    expect(b.lost).toBe(0);
    expect(sum(b)).toBeCloseTo(compositeSignalScore(dims, 90));
  });

  it("reports points lost to the security gate and slop dampener", () => {
    const sloppy = { ...dims, originality: 2.0 };
    const b = signalBreakdown(sloppy, 10);
    const raw = (0.35 * 4.1 + 0.3 * 2.0 + 0.25 * 3.7 + 0.1 * 3.7) * 20;
    expect(sum(b)).toBeCloseTo(compositeSignalScore(sloppy, 10));
    expect(sum(b) + b.lost).toBeCloseTo(raw);
  });
});

describe("security trust index", () => {
  const fullSource = { isOpenSource: true, hasCiBuilds: true, isAssetFree: true };

  it("builds a source baseline up to 75", () => {
    expect(sourceBaseline({ isOpenSource: false, hasCiBuilds: false, isAssetFree: false })).toBe(40);
    expect(sourceBaseline(fullSource)).toBe(75);
  });

  it("maps VirusTotal detections to modifiers", () => {
    expect(vtModifier(0)).toBe(25);
    expect(vtModifier(1)).toBe(0);
    expect(vtModifier(3)).toBe(0);
    expect(vtModifier(4)).toBe(-10);
    expect(vtModifier(5)).toBe(-20);
    expect(vtModifier(50)).toBe(-30);
    expect(vtModifier(null)).toBe(0);
    expect(vtVerdict(2)).toBe("heuristic");
    expect(vtVerdict(undefined)).toBe("unscanned");
  });

  it("clamps to [0, 100]", () => {
    const flags: SecurityFlag[] = [{ releaseId: "r1", status: "verified_threat", reviewerWeight: 2 }];
    expect(
      securityTrustIndex({ ...fullSource, latestVtMaliciousCount: 0, flags: [] }),
    ).toBe(100);
    expect(
      securityTrustIndex({
        isOpenSource: false,
        hasCiBuilds: false,
        isAssetFree: false,
        latestVtMaliciousCount: 20,
        flags,
      }),
    ).toBe(0);
  });

  it("penalizes verified threats on any release, and nothing else", () => {
    const flags: SecurityFlag[] = [
      { releaseId: "old", status: "verified_threat", reviewerWeight: 1 },
      { releaseId: "old", status: "resolved_in_newer_release", reviewerWeight: 2 },
      { releaseId: "new", status: "pending_verification", reviewerWeight: 1 },
      { releaseId: "new", status: "false_positive", reviewerWeight: 1 },
      { releaseId: "new", status: "verified_threat", reviewerWeight: 0.5 },
    ];
    expect(flagPenalty(flags)).toBe(75);
    expect(flagPenalty([])).toBe(0);
  });

  it("a clean scan of the latest release clears threats on older releases only", () => {
    const flags: SecurityFlag[] = [
      { releaseId: "v1", status: "verified_threat", reviewerWeight: 1.5 },
      { releaseId: "v1", status: "pending_verification", reviewerWeight: 1 },
      { releaseId: "v1", status: "false_positive", reviewerWeight: 1 },
      { releaseId: "v2", status: "verified_threat", reviewerWeight: 1 },
    ];
    expect(flagPenalty(flags)).toBe(125);
    const cleared = threatsClearedByCleanScan(flags, "v2");
    expect(cleared.map((f) => f.status)).toEqual([
      "resolved_in_newer_release",
      "pending_verification",
      "false_positive",
      "verified_threat",
    ]);
    expect(flagPenalty(cleared)).toBe(50);
  });
});

describe("aggregateProject", () => {
  const now = new Date("2026-12-01T00:00:00Z");
  const old = new Date("2025-01-01T00:00:00Z");
  const releases = [
    { id: "v1", releasedAt: new Date("2026-06-01"), isLatest: false, vtMaliciousCount: 0 },
    { id: "v2", releasedAt: new Date("2026-11-01"), isLatest: true, vtMaliciousCount: 0 },
  ];
  const review = (over: Partial<AggregateReview>): AggregateReview => ({
    userId: "u1",
    releaseId: "v2",
    os: "windows",
    arch: "x86_64",
    performanceScore: 4,
    originalityScore: 4,
    completenessScore: 4,
    setupEaseScore: 4,
    tags: [],
    helpfulUpvotes: 0,
    user: { tier: "tier_1_community", accountCreatedAt: old },
    ...over,
  });

  it("excludes maintainer self-reviews from every metric", () => {
    const base = {
      isOpenSource: true,
      hasCiBuilds: true,
      isAssetFree: true,
      maintainerUserId: "maint",
      releases,
      flags: [],
      now,
    };
    const honest = aggregateProject({ ...base, reviews: [review({ userId: "u1" })] });
    const withSelf = aggregateProject({
      ...base,
      reviews: [
        review({ userId: "u1" }),
        review({
          userId: "maint",
          performanceScore: 5,
          originalityScore: 5,
          completenessScore: 5,
          setupEaseScore: 5,
          tags: ["60fps"],
          user: { tier: "tier_3_maintainer", accountCreatedAt: old },
        }),
      ],
    });
    expect(withSelf).toEqual(honest);
    expect(withSelf.totalReviews).toBe(1);
  });

  it("weights reviews on older releases less than current ones", () => {
    const s = aggregateProject({
      isOpenSource: true,
      hasCiBuilds: true,
      isAssetFree: true,
      maintainerUserId: null,
      releases,
      flags: [],
      now,
      reviews: [
        review({ userId: "a", releaseId: "v1", performanceScore: 1 }),
        review({ userId: "b", releaseId: "v2", performanceScore: 5 }),
      ],
    });
    const wOld = Math.exp(-0.35);
    expect(s.weightedPerformance).toBeCloseTo((5 * 3.2 + wOld * 1 + 5) / (5 + wOld + 1), 2);
  });

  it("builds OS breakdown and top tags", () => {
    const s = aggregateProject({
      isOpenSource: false,
      hasCiBuilds: false,
      isAssetFree: true,
      maintainerUserId: null,
      releases,
      flags: [],
      now,
      reviews: [
        review({ userId: "a", os: "linux_steamos", tags: ["60fps", "stable"] }),
        review({ userId: "b", os: "linux_steamos", tags: ["60fps"], performanceScore: 5 }),
        review({ userId: "c", os: "windows", tags: ["crashes"] }),
      ],
    });
    expect(s.osBreakdown.linux_steamos?.count).toBe(2);
    expect(s.osBreakdown.windows).toEqual({ avg: 4, count: 1 });
    expect(s.topTags[0]).toBe("60fps");
    expect(s.securityTrustIndex).toBe(40 + 5 + 25);
  });
});
