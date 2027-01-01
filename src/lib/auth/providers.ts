import { env } from "@/lib/env";

export type OAuthProviderId = "github" | "gitlab" | "discord" | "steam";
export type ForgeProviderId = "github" | "gitlab";

export const PROVIDER_LABEL: Record<OAuthProviderId, string> = {
  github: "GitHub",
  gitlab: "GitLab",
  discord: "Discord",
  steam: "Steam",
};

/** OAuth sign-ins with credentials configured, in display order. Must match `providers()` in `src/auth.ts`. */
export function enabledOAuthProviders(): OAuthProviderId[] {
  const e = env();
  const out: OAuthProviderId[] = [];
  if (e.AUTH_GITHUB_ID && e.AUTH_GITHUB_SECRET) out.push("github");
  if (e.AUTH_GITLAB_ID && e.AUTH_GITLAB_SECRET) out.push("gitlab");
  if (e.AUTH_DISCORD_ID && e.AUTH_DISCORD_SECRET) out.push("discord");
  if (e.AUTH_STEAM_ENABLED) out.push("steam");
  return out;
}

/** Forge sign-ins that can prove repo ownership. */
export function enabledForgeProviders(): ForgeProviderId[] {
  return enabledOAuthProviders().filter((p): p is ForgeProviderId => p === "github" || p === "gitlab");
}

/** "A", "A or B", "A, B or C". */
export function orList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;
}
