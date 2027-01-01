import { siteSettings } from "@db/schema";
import { isStaff } from "@/lib/auth/permissions";
import { db as defaultDb, type Database } from "@/lib/db";
import { MutationError, type Actor } from "@/lib/services/mutations";
import { DEFAULT_SITE_SETTINGS, siteSettingsSchema, type SiteSettings } from "@/lib/validation/schemas";

const TTL_MS = 30_000;
const cache = globalThis as unknown as { siteSettings?: { value: SiteSettings; at: number } };

/** Typed settings merged over defaults; rows that no longer validate are ignored. */
export async function loadSiteSettings(db: Database): Promise<SiteSettings> {
  const rows = await db.select({ key: siteSettings.key, value: siteSettings.value }).from(siteSettings);
  const merged: Record<string, unknown> = { ...DEFAULT_SITE_SETTINGS };
  const shape = siteSettingsSchema.shape;
  for (const { key, value } of rows) {
    if (!(key in shape)) continue;
    const parsed = shape[key as keyof SiteSettings].safeParse(value);
    if (parsed.success) merged[key] = parsed.data;
  }
  return merged as SiteSettings;
}

export async function getSiteSettings(db: Database = defaultDb()): Promise<SiteSettings> {
  const hit = cache.siteSettings;
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = await loadSiteSettings(db);
  cache.siteSettings = { value, at: Date.now() };
  return value;
}

export function invalidateSiteSettings(): void {
  cache.siteSettings = undefined;
}

/** Read-only mode blocks every non-staff write. */
export async function assertWritable(actor: Pick<Actor, "role">, db?: Database): Promise<void> {
  if (isStaff(actor.role)) return;
  if ((await getSiteSettings(db)).readOnlyMode) {
    throw new MutationError(403, "The site is in read-only mode right now. Try again later.");
  }
}
