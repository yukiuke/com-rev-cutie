import { randomBytes } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { accounts, projects, users } from "@db/schema";
import type { Database } from "@/lib/db";
import {
  maxTier,
  parseOAuthProfile,
  sanitizeUsername,
  tierForSignals,
  type OAuthSignals,
} from "./tiering";

async function gitlabPublicRepoCount(userId: string, accessToken: string): Promise<number> {
  try {
    const res = await fetch(
      `https://gitlab.com/api/v4/users/${encodeURIComponent(userId)}/projects?visibility=public&per_page=1`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(5000),
        redirect: "error",
      },
    );
    const total = Number(res.headers.get("x-total"));
    return Number.isFinite(total) ? total : 0;
  } catch {
    return 0;
  }
}

async function uniqueUsername(db: Database, userId: string, login: string): Promise<string> {
  const base = sanitizeUsername(login);
  for (const candidate of [base, `${base}_${randomBytes(2).toString("hex")}`]) {
    const [taken] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.username, candidate), ne(users.id, userId)))
      .limit(1);
    if (!taken) return candidate;
  }
  return `${base.slice(0, 20)}_${randomBytes(4).toString("hex")}`;
}

/**
 * Records OAuth provenance and raises (never lowers) the user's verification tier.
 */
export async function applySignIn(
  db: Database,
  userId: string,
  provider: string | undefined,
  profile: unknown,
  accessToken: string | undefined,
): Promise<void> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) return;

  let signals: OAuthSignals | null = provider ? parseOAuthProfile(provider, profile) : null;
  if (signals?.provider === "gitlab" && accessToken) {
    signals = { ...signals, publicRepoCount: await gitlabPublicRepoCount(signals.providerId, accessToken) };
  }

  const [maintained] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.maintainerUserId, userId))
    .limit(1);

  const tier = maxTier(user.tier, tierForSignals(signals, Boolean(maintained)));
  const patch: Partial<typeof users.$inferInsert> = { tier };

  if (signals) {
    // Keep the first linked provider as the trust anchor for account age.
    if (!user.oauthProvider) {
      patch.oauthProvider = signals.provider;
      patch.oauthProviderId = signals.providerId;
      patch.oauthAccountCreatedAt = signals.accountCreatedAt;
    }
    patch.publicRepoCount = Math.max(user.publicRepoCount, signals.publicRepoCount);
    if (signals.login && user.username.startsWith("user_")) {
      patch.username = await uniqueUsername(db, userId, signals.login);
    }
  }

  await db.update(users).set(patch).where(eq(users.id, userId));

  if (signals?.login) {
    await db
      .update(accounts)
      .set({ login: signals.login })
      .where(
        and(
          eq(accounts.userId, userId),
          eq(accounts.provider, signals.provider),
          eq(accounts.providerAccountId, signals.providerId),
        ),
      );
  }
}
