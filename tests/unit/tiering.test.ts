import { describe, expect, it } from "vitest";
import {
  discordSnowflakeDate,
  maxTier,
  parseOAuthProfile,
  sanitizeUsername,
  tierForSignals,
} from "@/lib/auth/tiering";
import { actorOwnsRepo } from "@/lib/services/mutations";

describe("tier assignment", () => {
  it("maps providers to tiers", () => {
    expect(tierForSignals({ provider: "github", publicRepoCount: 3 }, false)).toBe("tier_2_developer");
    expect(tierForSignals({ provider: "gitlab", publicRepoCount: 1 }, false)).toBe("tier_2_developer");
    expect(tierForSignals({ provider: "github", publicRepoCount: 0 }, false)).toBe("tier_1_community");
    expect(tierForSignals({ provider: "discord", publicRepoCount: 0 }, false)).toBe("tier_1_community");
    expect(tierForSignals(null, false)).toBe("tier_0_unverified");
    expect(tierForSignals(null, true)).toBe("tier_3_maintainer");
  });

  it("never lowers a tier", () => {
    expect(maxTier("tier_3_maintainer", "tier_1_community")).toBe("tier_3_maintainer");
    expect(maxTier("tier_0_unverified", "tier_2_developer")).toBe("tier_2_developer");
  });

  it("parses provider profiles defensively", () => {
    expect(parseOAuthProfile("github", { id: 1, login: "a", public_repos: 4, created_at: "2020-01-01T00:00:00Z" }))
      .toMatchObject({ provider: "github", providerId: "1", publicRepoCount: 4 });
    expect(parseOAuthProfile("github", { nope: true })).toBeNull();
    expect(parseOAuthProfile("steam", { id: 1 })).toBeNull();
    expect(parseOAuthProfile("myspace", { id: 1 })).toBeNull();
  });

  it("parses Steam profiles with and without public data", () => {
    expect(
      parseOAuthProfile("steam", { steamid: "76561197960435530", personaname: "Rin", timecreated: 1063407589 }),
    ).toEqual({
      provider: "steam",
      providerId: "76561197960435530",
      login: "Rin",
      accountCreatedAt: new Date(1063407589 * 1000),
      publicRepoCount: 0,
    });
    expect(parseOAuthProfile("steam", { steamid: "76561197960435530" })).toMatchObject({
      login: null,
      accountCreatedAt: null,
    });
    expect(
      parseOAuthProfile("steam", { steamid: "76561197960435530", personaname: "Rin", customurl: "rinfgc" }),
    ).toMatchObject({ login: "rinfgc" });
    expect(parseOAuthProfile("steam", { steamid: "123" })).toBeNull();
    expect(tierForSignals({ provider: "steam", publicRepoCount: 0 }, false)).toBe("tier_1_community");
  });

  it("decodes Discord snowflake creation dates", () => {
    expect(discordSnowflakeDate("175928847299117063")?.toISOString()).toBe("2016-04-30T11:18:25.796Z");
    expect(discordSnowflakeDate("not-a-snowflake")).toBeNull();
  });

  it("sanitizes usernames", () => {
    expect(sanitizeUsername("Cool Dev!!")).toBe("cool_dev_");
    expect(sanitizeUsername("x")).toBe("user_x");
  });
});

describe("maintainer repo ownership", () => {
  it("matches the repo owner against the linked login for that forge, case-insensitively", () => {
    expect(actorOwnsRepo({ forgeLogins: { github: "rin" } }, "https://github.com/Rin/recomp")).toBe(true);
    expect(actorOwnsRepo({ forgeLogins: { gitlab: "Rin" } }, "https://gitlab.com/rin/group/recomp")).toBe(true);
    expect(actorOwnsRepo({ forgeLogins: { github: "rin" } }, "https://github.com/rinx/recomp")).toBe(false);
  });

  it("never accepts a login from a different forge", () => {
    expect(actorOwnsRepo({ forgeLogins: { gitlab: "rin" } }, "https://github.com/rin/recomp")).toBe(false);
    expect(actorOwnsRepo({ forgeLogins: { github: "rin" } }, "https://gitlab.com/rin/recomp")).toBe(false);
  });

  it("rejects users without a linked forge account (e.g. Steam-only) and unsupported hosts", () => {
    expect(actorOwnsRepo({ forgeLogins: {} }, "https://github.com/rin/recomp")).toBe(false);
    expect(actorOwnsRepo({ forgeLogins: { github: "rin" } }, "https://codeberg.org/rin/recomp")).toBe(false);
  });
});
