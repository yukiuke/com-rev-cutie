import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { projectType, users, verificationTier } from "@db/schema";
import { db, sql } from "@/lib/db";
import { getEcosystemPulse, REVIEW_SPARK_DAYS, TRUST_BUCKETS } from "@/lib/queries";

const run = randomBytes(3).toString("hex");
let userId: string | undefined;

afterAll(async () => {
  if (userId) await db().delete(users).where(eq(users.id, userId));
  await sql().end();
});

const sum = (xs: number[]) => xs.reduce((s, n) => s + n, 0);

describe("ecosystem pulse distributions", () => {
  it("returns fixed-length, zero-filled series consistent with the headline counts", async () => {
    const pulse = await getEcosystemPulse();

    expect(pulse.trustHistogram).toHaveLength(TRUST_BUCKETS);
    expect(pulse.reviewsDaily).toHaveLength(REVIEW_SPARK_DAYS);
    expect(Object.keys(pulse.tierCounts).sort()).toEqual([...verificationTier.enumValues].sort());
    expect(Object.keys(pulse.typeCounts).sort()).toEqual([...projectType.enumValues].sort());

    const types = Object.values(pulse.typeCounts);
    expect(sum(types.map((t) => t.total))).toBe(pulse.projects);
    expect(sum(types.map((t) => t.forks))).toBe(pulse.forks);
    expect(pulse.tierCounts.tier_2_developer + pulse.tierCounts.tier_3_maintainer).toBe(pulse.verifiedDevelopers);
    expect(sum(pulse.reviewsDaily.slice(-7))).toBeLessThanOrEqual(pulse.reviews);
    expect(sum(pulse.trustHistogram)).toBeLessThanOrEqual(pulse.projects);
  });

  it("reflects new rows in the tier distribution", async () => {
    const before = await getEcosystemPulse();
    const [u] = await db()
      .insert(users)
      .values({ username: `pulse_${run}`, tier: "tier_2_developer" })
      .returning();
    userId = u!.id;
    const after = await getEcosystemPulse();
    expect(after.tierCounts.tier_2_developer).toBe(before.tierCounts.tier_2_developer + 1);
  });
});
