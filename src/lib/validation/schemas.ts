import { z } from "zod";
import {
  CPU_ARCH,
  EVIDENCE_HOSTS,
  PROJECT_TYPES,
  REPO_HOSTS,
  REVIEW_TAGS,
  SECURITY_BEHAVIORS,
  TARGET_OS,
} from "@/lib/constants";

/**
 * Accepts only `https://<exact allowlisted host>/...` with no credentials and
 * the default port, so lookalike hosts, `user@host` tricks, and alternate
 * ports are all rejected.
 */
export function isAllowlistedHttpsUrl(value: string, hosts: readonly string[]): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.username === "" &&
    url.password === "" &&
    url.port === "" &&
    hosts.includes(url.hostname)
  );
}

const allowlistedUrl = (hosts: readonly string[], label: string) =>
  z
    .string()
    .trim()
    .max(500)
    .refine((v) => isAllowlistedHttpsUrl(v, hosts), {
      message: `${label} must be an https URL on ${hosts.join(", ")}`,
    });

export const repoUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (v) =>
      isAllowlistedHttpsUrl(v, REPO_HOSTS) &&
      new URL(v).pathname.split("/").filter(Boolean).length >= 2,
    { message: `repo_url must be an https owner/repository URL on ${REPO_HOSTS.join(", ")}` },
  );

export const evidenceUrlSchema = allowlistedUrl(EVIDENCE_HOSTS, "evidence_url");

export const slugSchema = z
  .string()
  .min(2)
  .max(140)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "slug must be lowercase kebab-case");

export const sha256Schema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-f0-9]{64}$/, "sha256 must be 64 hex characters");

export const ratingSchema = z
  .number()
  .min(1)
  .max(5)
  .refine((v) => Number.isInteger(v * 2), { message: "ratings use 0.5 steps" });

export const projectTypeSchema = z.enum(PROJECT_TYPES);
export const targetOsSchema = z.enum(TARGET_OS);
export const cpuArchSchema = z.enum(CPU_ARCH);

/** Free-text target version: region, revision, ROM set date or serial ("Rev A (990608)", "USA 1.02"). */
export const gameVersionSchema = z
  .string()
  .trim()
  .max(80)
  .regex(/^[\p{L}\p{N} .,:;/()'+&#_-]*$/u, "game version may only contain letters, digits, spaces and . , : ; / ( ) ' + & # _ -")
  .transform((v) => v.replace(/\s+/g, " ") || undefined)
  .optional();

export const createProjectSchema = z.strictObject({
  gameId: z.uuid(),
  parentProjectId: z.uuid().optional(),
  slug: slugSchema,
  name: z.string().trim().min(2).max(200),
  summary: z.string().trim().min(10).max(280),
  type: projectTypeSchema,
  gameVersion: gameVersionSchema,
  repoUrl: repoUrlSchema.optional(),
  isOpenSource: z.boolean().default(false),
  isAssetFree: z.boolean().default(true),
  aiAssistedTag: z.boolean().default(false),
});

const platformChoice = z.string().trim().min(1).max(40).optional();

/** Which game a submission targets: an existing row or a catalog item to import. */
export const gameChoiceSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("local"), id: z.uuid() }),
  z.strictObject({
    kind: z.literal("wikidata"),
    qid: z.string().regex(/^Q[1-9][0-9]{0,12}$/, "invalid Wikidata ID"),
    platform: platformChoice,
  }),
  z.strictObject({ kind: z.literal("igdb"), id: z.number().int().positive().max(2_147_483_647), platform: platformChoice }),
]);

/**
 * Site submission form. `isOpenSource` is deliberately absent: the server takes
 * it from its own repo preview. The two content declarations must be explicit.
 */
export const submitProjectSchema = createProjectSchema
  .omit({ gameId: true, isOpenSource: true, isAssetFree: true, aiAssistedTag: true })
  .extend({
    game: gameChoiceSchema,
    isAssetFree: z.boolean({ error: "Say whether the project ships copyrighted game assets." }),
    aiAssistedTag: z.boolean({ error: "Say whether the project is AI-assisted." }),
  });

export const repoPreviewSchema = z.strictObject({ repoUrl: repoUrlSchema });
export const gameSearchSchema = z.strictObject({ q: z.string().trim().min(2).max(100) });
export const slugCheckSchema = z.strictObject({ slug: slugSchema });

export const createReleaseSchema = z.strictObject({
  projectId: z.uuid(),
  versionTag: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9._+-]+$/, "version tag may only contain letters, digits, . _ + -"),
  sha256Hash: sha256Schema.optional(),
});

export const createReviewSchema = z.strictObject({
  releaseId: z.uuid(),
  os: targetOsSchema,
  arch: cpuArchSchema.default("x86_64"),
  hardwareNotes: z.string().trim().max(160).optional(),
  performanceScore: ratingSchema,
  originalityScore: ratingSchema,
  completenessScore: ratingSchema,
  setupEaseScore: ratingSchema,
  tags: z
    .array(z.enum(REVIEW_TAGS))
    .max(3)
    .default([])
    .refine((t) => new Set(t).size === t.length, { message: "tags must be unique" }),
  body: z.string().trim().max(4000).optional(),
});

export const createSecurityReportSchema = z.strictObject({
  releaseId: z.uuid(),
  behaviorCategory: z.enum(SECURITY_BEHAVIORS),
  evidenceUrl: evidenceUrlSchema,
  description: z.string().trim().min(20).max(4000),
});

export const submitAiReportSchema = z.strictObject({
  projectId: z.uuid(),
  note: z.string().trim().min(20).max(500),
});

export const MODERATION_OUTCOMES = ["verified_threat", "false_positive", "resolved_in_newer_release"] as const;
/** Moderation outcomes plus `pending_verification`, which reopens a report (admins only). */
export const REPORT_TRANSITIONS = [...MODERATION_OUTCOMES, "pending_verification"] as const;

export const moderateSecurityReportSchema = z.strictObject({
  reportId: z.uuid(),
  status: z.enum(REPORT_TRANSITIONS),
  note: z.string().trim().max(500).optional(),
});

export const moderateAiReportSchema = z.strictObject({
  reportId: z.uuid(),
  status: z.enum(["confirmed", "rejected"]),
  note: z.string().trim().max(500).optional(),
});

export const linkForkParentSchema = z.strictObject({
  projectId: z.uuid(),
  parentProjectId: z.uuid(),
});

export const claimProjectSchema = z.strictObject({ projectId: z.uuid() });

export const voteReviewSchema = z.strictObject({ reviewId: z.uuid(), helpful: z.boolean() });

export const updateReviewSchema = createReviewSchema.omit({ releaseId: true }).extend({ reviewId: z.uuid() });
export const withdrawReviewSchema = z.strictObject({ reviewId: z.uuid() });

const csvEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .string()
    .optional()
    .transform((v) => (v ? v.split(",").filter(Boolean) : []))
    .pipe(z.array(z.enum(values)).max(values.length));

export const projectSearchSchema = z.object({
  q: z.string().trim().max(100).optional().default(""),
  type: csvEnum(PROJECT_TYPES),
  os: csvEnum(TARGET_OS),
  hideLowOriginality: z
    .enum(["true", "false", "1", "0"])
    .optional()
    .transform((v) => v === "true" || v === "1"),
  limit: z.coerce.number().int().min(1).max(50).default(24),
});

// ============================================================================
// ADMIN PANEL
// ============================================================================
export const USER_ROLES = ["user", "moderator", "admin"] as const;
export const VERIFICATION_TIERS = [
  "tier_0_unverified",
  "tier_1_community",
  "tier_2_developer",
  "tier_3_maintainer",
] as const;
export const FLAG_TARGET_TYPES = ["review", "user", "security_report"] as const;
export const BAN_DURATIONS = ["1d", "7d", "30d", "90d", "permanent", "custom"] as const;
export const BAN_DURATION_LABEL: Record<(typeof BAN_DURATIONS)[number], string> = {
  "1d": "1 day",
  "7d": "7 days",
  "30d": "30 days",
  "90d": "90 days",
  permanent: "Permanent",
  custom: "Until...",
};
const DURATION_DAYS = { "1d": 1, "7d": 7, "30d": 30, "90d": 90 } as const;

/** Narrowest allowed prefixes; wider ranges risk banning large shared networks. */
export const MIN_IPV4_PREFIX = 16;
export const MIN_IPV6_PREFIX = 32;

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6 = /^[0-9a-f:]+(:\d+\.\d+\.\d+\.\d+)?$/i;

/** Browser-safe IP version check (no node:net); Postgres has the final say on the cast. */
export function ipVersion(ip: string): 4 | 6 | 0 {
  if (IPV4.test(ip)) return 4;
  if (IPV6.test(ip) && ip.includes(":") && (ip.match(/::/g) ?? []).length <= 1 && ip.split(":").length <= 8) {
    return 6;
  }
  return 0;
}

export const cidrSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(64)
  .transform((value, ctx) => {
    const [ip = "", prefixRaw, ...rest] = value.split("/");
    const version = ipVersion(ip);
    if (!version || rest.length > 0) {
      ctx.addIssue({ code: "custom", message: "Enter an IPv4/IPv6 address or CIDR range." });
      return z.NEVER;
    }
    const max = version === 4 ? 32 : 128;
    const min = version === 4 ? MIN_IPV4_PREFIX : MIN_IPV6_PREFIX;
    const prefix = prefixRaw === undefined ? max : Number(prefixRaw);
    if (!/^\d{1,3}$/.test(prefixRaw ?? String(max)) || prefix > max) {
      ctx.addIssue({ code: "custom", message: `Prefix must be between /${min} and /${max}.` });
      return z.NEVER;
    }
    if (prefix < min) {
      ctx.addIssue({ code: "custom", message: `Ranges wider than /${min} are not allowed for IPv${version}.` });
      return z.NEVER;
    }
    return `${ip}/${prefix}`;
  });

const optionalNote = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || undefined)
    .optional();
const reasonSchema = z.string().trim().min(3, "Give a reason (3+ characters).").max(500);
const idList = z.array(z.uuid()).min(1).max(100);

const expiringBan = {
  duration: z.enum(BAN_DURATIONS),
  until: z.iso.datetime({ offset: true }).optional(),
};

function resolveExpiry(
  input: { duration: (typeof BAN_DURATIONS)[number]; until?: string },
  ctx: z.RefinementCtx,
): Date | null {
  if (input.duration === "permanent") return null;
  if (input.duration === "custom") {
    const until = input.until ? new Date(input.until) : null;
    if (!until || Number.isNaN(until.getTime()) || until.getTime() <= Date.now()) {
      ctx.addIssue({ code: "custom", path: ["until"], message: "Pick an expiry in the future." });
      return null;
    }
    return until;
  }
  return new Date(Date.now() + DURATION_DAYS[input.duration] * 86_400_000);
}

export const removeReviewSchema = z.strictObject({ reviewIds: idList, reason: reasonSchema });
export const restoreReviewSchema = z.strictObject({ reviewIds: idList, note: optionalNote(500) });
export const purgeReviewSchema = z.strictObject({
  reviewIds: idList,
  confirm: z.literal("PURGE", { message: "Type PURGE to confirm." }),
});

export const flagSchema = z.strictObject({
  targetType: z.enum(FLAG_TARGET_TYPES),
  targetIds: idList,
  note: optionalNote(1000),
});
export const resolveFlagSchema = z.strictObject({
  flagIds: idList,
  status: z.enum(["resolved", "dismissed"]),
  note: optionalNote(1000),
});

export const banUserSchema = z
  .strictObject({
    userId: z.uuid(),
    reason: reasonSchema,
    ...expiringBan,
    removeReviews: z.boolean().default(false),
  })
  .transform(({ duration, until, ...rest }, ctx) => ({ ...rest, expiresAt: resolveExpiry({ duration, until }, ctx) }));
export const unbanUserSchema = z.strictObject({ userId: z.uuid(), note: optionalNote(500) });

export const ipBanSchema = z
  .strictObject({ cidr: cidrSchema, reason: reasonSchema, ...expiringBan })
  .transform(({ duration, until, ...rest }, ctx) => ({ ...rest, expiresAt: resolveExpiry({ duration, until }, ctx) }));
export const ipUnbanSchema = z.strictObject({ banId: z.uuid(), note: optionalNote(500) });

export const setRoleSchema = z.strictObject({ userId: z.uuid(), role: z.enum(USER_ROLES) });

export const siteSettingsSchema = z.strictObject({
  readOnlyMode: z.boolean(),
  registrationsOpen: z.boolean(),
  announcementBanner: z.string().trim().max(280),
  minReviewTier: z.enum(VERIFICATION_TIERS),
});
export type SiteSettings = z.infer<typeof siteSettingsSchema>;
export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  readOnlyMode: false,
  registrationsOpen: true,
  announcementBanner: "",
  minReviewTier: "tier_0_unverified",
};
export const updateSiteSettingsSchema = siteSettingsSchema.partial();

const page = z.coerce.number().int().min(1).max(10_000).catch(1);
const search = z.string().trim().max(100).catch("");

export const adminReviewsQuerySchema = z.object({
  q: search,
  status: z.enum(["visible", "removed", "all"]).catch("visible"),
  flagged: z.enum(["1", ""]).catch(""),
  user: z.uuid().optional().catch(undefined),
  page,
});
export const adminReportsQuerySchema = z.object({
  q: search,
  status: z
    .enum(["open", "all", "pending_verification", "verified_threat", "resolved_in_newer_release", "false_positive"])
    .catch("open"),
  page,
});
export const adminAiReportsQuerySchema = z.object({
  q: search,
  status: z.enum(["pending", "confirmed", "rejected", "all"]).catch("pending"),
  page,
});
export const adminFlagsQuerySchema = z.object({
  status: z.enum(["open", "resolved", "dismissed", "all"]).catch("open"),
  type: z.enum([...FLAG_TARGET_TYPES, "all"]).catch("all"),
  page,
});
export const adminUsersQuerySchema = z.object({
  q: search,
  role: z.enum([...USER_ROLES, "staff", "all"]).catch("all"),
  banned: z.enum(["1", ""]).catch(""),
  page,
});
export const adminAuditQuerySchema = z.object({
  q: search,
  target: z.uuid().optional().catch(undefined),
  page,
});
export const adminIpBansQuerySchema = z.object({
  status: z.enum(["active", "all"]).catch("active"),
  page,
});
export const adminGamesQuerySchema = z.object({
  q: search,
  linked: z.enum(["all", "unlinked"]).catch("all"),
  page,
});

// ---------------------------------------------------------------------------
// Admin: games
// ---------------------------------------------------------------------------
const qidField = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^(Q[1-9][0-9]{0,12})?$/, "Wikidata IDs look like Q5230754")
  .transform((v) => v || null);
const igdbField = z
  .union([z.literal(""), z.coerce.number().int().positive().max(2_147_483_647)])
  .transform((v) => (v === "" ? null : v));
const gameFields = {
  title: z.string().trim().min(1).max(200),
  originalPlatform: z.string().trim().min(1).max(40),
  releaseYear: z
    .union([z.literal(""), z.coerce.number().int().min(1950).max(2100)])
    .transform((v) => (v === "" ? null : v)),
  wikidataId: qidField,
  igdbId: igdbField,
};

export const createGameSchema = z.strictObject({ ...gameFields, note: optionalNote(500) });
export const updateGameSchema = z.strictObject({ gameId: z.uuid(), ...gameFields, note: optionalNote(500) });
export const mergeGamesSchema = z
  .strictObject({ sourceId: z.uuid(), targetId: z.uuid(), note: optionalNote(500) })
  .refine((v) => v.sourceId !== v.targetId, { message: "Pick two different games.", path: ["targetId"] });

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type GameChoice = z.infer<typeof gameChoiceSchema>;
export type SubmitProjectInput = z.output<typeof submitProjectSchema>;
export type CreateReleaseInput = z.infer<typeof createReleaseSchema>;
export type CreateReviewInput = z.infer<typeof createReviewSchema>;
export type UpdateReviewInput = z.infer<typeof updateReviewSchema>;
export type WithdrawReviewInput = z.infer<typeof withdrawReviewSchema>;
export type CreateSecurityReportInput = z.infer<typeof createSecurityReportSchema>;
export type SubmitAiReportInput = z.infer<typeof submitAiReportSchema>;
export type VoteReviewInput = z.infer<typeof voteReviewSchema>;
export type ModerateSecurityReportInput = z.infer<typeof moderateSecurityReportSchema>;
export type ModerateAiReportInput = z.infer<typeof moderateAiReportSchema>;
export type ProjectSearchInput = z.infer<typeof projectSearchSchema>;
export type RemoveReviewInput = z.infer<typeof removeReviewSchema>;
export type FlagInput = z.infer<typeof flagSchema>;
export type ResolveFlagInput = z.infer<typeof resolveFlagSchema>;
export type BanUserInput = z.output<typeof banUserSchema>;
export type IpBanInput = z.output<typeof ipBanSchema>;
export type SetRoleInput = z.infer<typeof setRoleSchema>;
