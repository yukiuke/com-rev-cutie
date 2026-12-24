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

export const createProjectSchema = z.strictObject({
  gameId: z.uuid(),
  parentProjectId: z.uuid().optional(),
  slug: slugSchema,
  name: z.string().trim().min(2).max(200),
  summary: z.string().trim().min(10).max(280),
  type: projectTypeSchema,
  repoUrl: repoUrlSchema.optional(),
  isOpenSource: z.boolean().default(false),
  isAssetFree: z.boolean().default(true),
  aiAssistedTag: z.boolean().default(false),
});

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

export const MODERATION_OUTCOMES = ["verified_threat", "false_positive", "resolved_in_newer_release"] as const;

export const moderateSecurityReportSchema = z.strictObject({
  reportId: z.uuid(),
  status: z.enum(MODERATION_OUTCOMES),
  note: z.string().trim().max(500).optional(),
});

export const linkForkParentSchema = z.strictObject({
  projectId: z.uuid(),
  parentProjectId: z.uuid(),
});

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

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type CreateReleaseInput = z.infer<typeof createReleaseSchema>;
export type CreateReviewInput = z.infer<typeof createReviewSchema>;
export type CreateSecurityReportInput = z.infer<typeof createSecurityReportSchema>;
export type ModerateSecurityReportInput = z.infer<typeof moderateSecurityReportSchema>;
export type ProjectSearchInput = z.infer<typeof projectSearchSchema>;
