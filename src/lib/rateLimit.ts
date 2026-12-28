import { randomBytes } from "node:crypto";
import { redis } from "@/lib/redis";

export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

export const RATE_LIMITS = {
  search: { limit: 60, windowMs: 60_000 },
  createProject: { limit: 5, windowMs: 24 * 3_600_000 },
  publishRelease: { limit: 20, windowMs: 24 * 3_600_000 },
  submitReview: { limit: 10, windowMs: 3_600_000 },
  withdrawReview: { limit: 10, windowMs: 3_600_000 },
  securityReport: { limit: 5, windowMs: 24 * 3_600_000 },
  aiReport: { limit: 5, windowMs: 24 * 3_600_000 },
  linkFork: { limit: 20, windowMs: 3_600_000 },
  claimProject: { limit: 10, windowMs: 3_600_000 },
  reviewVote: { limit: 60, windowMs: 3_600_000 },
  repoPreview: { limit: 20, windowMs: 600_000 },
  gameSearch: { limit: 60, windowMs: 60_000 },
  steamLogin: { limit: 20, windowMs: 600_000 },
} as const satisfies Record<string, RateLimitRule>;

export type RateLimitAction = keyof typeof RATE_LIMITS;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

/** Sliding-window log backed by a Redis sorted set (one member per request). */
export async function rateLimit(
  action: RateLimitAction,
  subject: string,
  rule: RateLimitRule = RATE_LIMITS[action],
): Promise<RateLimitResult> {
  const key = `rl:${action}:${subject}`;
  const now = Date.now();
  const member = `${now}:${randomBytes(4).toString("hex")}`;

  const results = await redis()
    .multi()
    .zremrangebyscore(key, 0, now - rule.windowMs)
    .zadd(key, now, member)
    .zcard(key)
    .zrange(key, 0, 0, "WITHSCORES")
    .pexpire(key, rule.windowMs)
    .exec();

  const count = Number(results?.[2]?.[1] ?? 0);
  if (count <= rule.limit) {
    return { allowed: true, remaining: rule.limit - count, retryAfterMs: 0 };
  }
  await redis().zrem(key, member);
  const oldest = Number((results?.[3]?.[1] as string[] | undefined)?.[1] ?? now);
  return { allowed: false, remaining: 0, retryAfterMs: Math.max(0, oldest + rule.windowMs - now) };
}
