import { z } from "zod";
import type { VerificationTier } from "@db/schema";

export { atLeast, maxTier, tierRank, TIER_ORDER } from "./tiers";

export type OAuthProvider = "github" | "gitlab" | "discord" | "steam";

export interface OAuthSignals {
  provider: OAuthProvider;
  providerId: string;
  login: string | null;
  accountCreatedAt: Date | null;
  publicRepoCount: number;
}

const DISCORD_EPOCH = 1420070400000n;

/** Discord snowflakes encode the account creation time in their top 42 bits. */
export function discordSnowflakeDate(id: string): Date | null {
  if (!/^\d{15,21}$/.test(id)) return null;
  return new Date(Number((BigInt(id) >> 22n) + DISCORD_EPOCH));
}

const githubProfile = z.object({
  id: z.union([z.number(), z.string()]),
  login: z.string(),
  created_at: z.string().optional(),
  public_repos: z.number().optional(),
});
const gitlabProfile = z.object({
  id: z.union([z.number(), z.string()]),
  username: z.string(),
  created_at: z.string().optional(),
});
const discordProfile = z.object({ id: z.string(), username: z.string() });
const steamProfile = z.object({
  steamid: z.string().regex(/^\d{17}$/),
  personaname: z.string().nullish(),
  customurl: z.string().nullish(),
  timecreated: z.number().int().positive().nullish(),
});

const toDate = (s: string | undefined) => {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};

export function parseOAuthProfile(provider: string, profile: unknown): OAuthSignals | null {
  switch (provider) {
    case "github": {
      const p = githubProfile.safeParse(profile);
      if (!p.success) return null;
      return {
        provider,
        providerId: String(p.data.id),
        login: p.data.login,
        accountCreatedAt: toDate(p.data.created_at),
        publicRepoCount: p.data.public_repos ?? 0,
      };
    }
    case "gitlab": {
      const p = gitlabProfile.safeParse(profile);
      if (!p.success) return null;
      return {
        provider,
        providerId: String(p.data.id),
        login: p.data.username,
        accountCreatedAt: toDate(p.data.created_at),
        publicRepoCount: 0,
      };
    }
    case "discord": {
      const p = discordProfile.safeParse(profile);
      if (!p.success) return null;
      return {
        provider,
        providerId: p.data.id,
        login: p.data.username,
        accountCreatedAt: discordSnowflakeDate(p.data.id),
        publicRepoCount: 0,
      };
    }
    case "steam": {
      const p = steamProfile.safeParse(profile);
      if (!p.success) return null;
      return {
        provider,
        providerId: p.data.steamid,
        login: p.data.customurl || p.data.personaname || null,
        accountCreatedAt: p.data.timecreated ? new Date(p.data.timecreated * 1000) : null,
        publicRepoCount: 0,
      };
    }
    default:
      return null;
  }
}

/**
 * GitHub/GitLab with public repos -> developer, Discord/Steam -> community,
 * anything else (email) -> unverified. Maintainer status is layered on top.
 */
export function tierForSignals(
  signals: Pick<OAuthSignals, "provider" | "publicRepoCount"> | null,
  maintainsProject: boolean,
): VerificationTier {
  if (maintainsProject) return "tier_3_maintainer";
  if (!signals) return "tier_0_unverified";
  if ((signals.provider === "github" || signals.provider === "gitlab") && signals.publicRepoCount > 0) {
    return "tier_2_developer";
  }
  return "tier_1_community";
}

export function sanitizeUsername(login: string): string {
  const cleaned = login
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 24);
  return cleaned.length >= 2 ? cleaned : `user_${cleaned}`;
}
