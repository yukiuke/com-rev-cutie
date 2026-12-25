import { z } from "zod";

const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : undefined));

const flag = z
  .union([z.literal(""), z.stringbool()])
  .optional()
  .transform((v) => v === true);

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  AUTH_SECRET: optional,
  AUTH_URL: optional,
  AUTH_GITHUB_ID: optional,
  AUTH_GITHUB_SECRET: optional,
  AUTH_GITLAB_ID: optional,
  AUTH_GITLAB_SECRET: optional,
  AUTH_DISCORD_ID: optional,
  AUTH_DISCORD_SECRET: optional,
  AUTH_STEAM_ENABLED: flag,
  STEAM_WEB_API_KEY: optional,
  EMAIL_SERVER: optional,
  EMAIL_FROM: optional,
  GITHUB_API_TOKEN: optional,
  GITLAB_API_TOKEN: optional,
  VIRUSTOTAL_API_KEY: optional,
  /** Twitch app credentials for the IGDB fallback game catalog; both or neither. */
  IGDB_CLIENT_ID: optional,
  IGDB_CLIENT_SECRET: optional,
  /** Proxies in front of the app that append to X-Forwarded-For; 0 disables IP capture and IP bans. */
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  IP_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(90),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

export function env(): Env {
  if (!cached) {
    const parsed = envSchema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error(`Invalid environment: ${z.prettifyError(parsed.error)}`);
    }
    cached = parsed.data;
  }
  return cached;
}
