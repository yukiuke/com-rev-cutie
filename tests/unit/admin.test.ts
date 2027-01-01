import { describe, expect, it } from "vitest";
import { can, isStaff, PERMISSIONS } from "@/lib/auth/permissions";
import { normalizeIp, resolveClientIp } from "@/lib/clientIp";
import {
  banUserSchema,
  cidrSchema,
  ipBanSchema,
  moderateSecurityReportSchema,
  purgeReviewSchema,
  removeReviewSchema,
  siteSettingsSchema,
  updateSiteSettingsSchema,
} from "@/lib/validation/schemas";

describe("resolveClientIp", () => {
  it("trusts nothing when no proxy hops are configured", () => {
    expect(resolveClientIp("1.2.3.4", 0)).toBeNull();
    expect(resolveClientIp(null, 1)).toBeNull();
  });

  it("takes the entry appended by the outermost trusted proxy, not the client-supplied first entry", () => {
    expect(resolveClientIp("6.6.6.6, 203.0.113.7", 1)).toBe("203.0.113.7");
    expect(resolveClientIp("6.6.6.6, 203.0.113.7, 10.0.0.2", 2)).toBe("203.0.113.7");
  });

  it("returns null when there are fewer entries than hops or the entry is garbage", () => {
    expect(resolveClientIp("203.0.113.7", 2)).toBeNull();
    expect(resolveClientIp("not-an-ip", 1)).toBeNull();
  });

  it("normalizes ports, brackets and IPv4-mapped IPv6", () => {
    expect(normalizeIp("203.0.113.7:51234")).toBe("203.0.113.7");
    expect(normalizeIp("[2001:DB8::1]:443")).toBe("2001:db8::1");
    expect(normalizeIp("::ffff:198.51.100.9")).toBe("198.51.100.9");
  });
});

describe("cidrSchema", () => {
  it("turns bare addresses into host ranges", () => {
    expect(cidrSchema.parse("203.0.113.7")).toBe("203.0.113.7/32");
    expect(cidrSchema.parse("2001:DB8::1")).toBe("2001:db8::1/128");
  });

  it("accepts ranges within the allowed width", () => {
    expect(cidrSchema.parse("203.0.113.0/24")).toBe("203.0.113.0/24");
    expect(cidrSchema.parse("10.1.0.0/16")).toBe("10.1.0.0/16");
    expect(cidrSchema.parse("2001:db8::/32")).toBe("2001:db8::/32");
  });

  it.each([
    ["everything", "0.0.0.0/0"],
    ["too wide v4", "10.0.0.0/8"],
    ["too wide v6", "2001::/16"],
    ["prefix out of range", "1.2.3.4/33"],
    ["not an ip", "example.com"],
    ["octet overflow", "300.1.1.1"],
    ["junk prefix", "1.2.3.4/abc"],
  ])("rejects %s", (_, value) => {
    expect(cidrSchema.safeParse(value).success).toBe(false);
  });
});

describe("admin input schemas", () => {
  const id = "4b0a1b52-7a3e-4f0e-9c2a-6f3d2a1b0c9d";

  it("requires a removal reason and caps bulk size", () => {
    expect(removeReviewSchema.safeParse({ reviewIds: [id], reason: "" }).success).toBe(false);
    expect(removeReviewSchema.safeParse({ reviewIds: Array(101).fill(id), reason: "spam" }).success).toBe(false);
    expect(removeReviewSchema.safeParse({ reviewIds: [id], reason: "spam" }).success).toBe(true);
  });

  it("requires the typed confirmation to purge", () => {
    expect(purgeReviewSchema.safeParse({ reviewIds: [id], confirm: "purge" }).success).toBe(false);
    expect(purgeReviewSchema.safeParse({ reviewIds: [id], confirm: "PURGE" }).success).toBe(true);
  });

  it("resolves ban durations to an expiry", () => {
    const week = banUserSchema.parse({ userId: id, reason: "spam", duration: "7d" });
    expect(week.expiresAt!.getTime()).toBeGreaterThan(Date.now() + 6.9 * 86_400_000);
    expect(banUserSchema.parse({ userId: id, reason: "spam", duration: "permanent" }).expiresAt).toBeNull();
    expect(week.removeReviews).toBe(false);
  });

  it("requires a future date for custom bans", () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    const future = new Date(Date.now() + 86_400_000).toISOString();
    expect(ipBanSchema.safeParse({ cidr: "203.0.113.7", reason: "abuse", duration: "custom" }).success).toBe(false);
    expect(ipBanSchema.safeParse({ cidr: "203.0.113.7", reason: "abuse", duration: "custom", until: past }).success).toBe(false);
    expect(ipBanSchema.parse({ cidr: "203.0.113.7", reason: "abuse", duration: "custom", until: future }).expiresAt).toEqual(
      new Date(future),
    );
  });

  it("allows reopening reports in the schema (permission is checked in the service)", () => {
    expect(moderateSecurityReportSchema.safeParse({ reportId: id, status: "pending_verification" }).success).toBe(true);
  });

  it("validates site settings and rejects unknown keys", () => {
    expect(updateSiteSettingsSchema.safeParse({ readOnlyMode: true }).success).toBe(true);
    expect(updateSiteSettingsSchema.safeParse({ evil: true }).success).toBe(false);
    expect(siteSettingsSchema.shape.announcementBanner.safeParse("x".repeat(281)).success).toBe(false);
    expect(siteSettingsSchema.shape.minReviewTier.safeParse("tier_9_god").success).toBe(false);
  });
});

describe("permissions", () => {
  it("grants users nothing", () => {
    for (const p of PERMISSIONS) expect(can({ role: "user" }, p)).toBe(false);
    expect(isStaff("user")).toBe(false);
  });

  it("lets moderators moderate content and ban regular users only", () => {
    const mod = { role: "moderator" as const };
    for (const p of ["admin.access", "review.remove", "review.restore", "flag.create", "flag.resolve", "report.moderate", "ai.moderate", "user.ban", "game.edit"] as const) {
      expect(can(mod, p)).toBe(true);
    }
    for (const p of ["review.purge", "report.reopen", "user.ban_staff", "ip.view", "ip.ban", "role.grant", "settings.edit", "game.merge"] as const) {
      expect(can(mod, p)).toBe(false);
    }
  });

  it("gives admins everything", () => {
    for (const p of PERMISSIONS) expect(can({ role: "admin" }, p)).toBe(true);
    expect(can(null, "admin.access")).toBe(false);
  });
});
