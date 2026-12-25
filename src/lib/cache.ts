import { redis } from "@/lib/redis";

/** Batch read of string values; missing keys and Redis errors come back as undefined. */
export async function readStrings(keys: string[]): Promise<Array<string | undefined>> {
  if (keys.length === 0) return [];
  try {
    return (await redis().mget(...keys)).map((v) => v ?? undefined);
  } catch (err) {
    console.warn("[cache] mget failed", err);
    return keys.map(() => undefined);
  }
}

export async function writeStrings(entries: Array<[string, string]>, ttlSeconds: number): Promise<void> {
  if (entries.length === 0) return;
  try {
    const multi = redis().multi();
    for (const [k, v] of entries) multi.set(k, v, "EX", ttlSeconds);
    await multi.exec();
  } catch (err) {
    console.warn("[cache] write failed", err);
  }
}

/**
 * Read-through JSON cache in Redis. Loader errors are not cached; a Redis
 * outage degrades to calling the loader directly. Values must round-trip
 * through JSON (use ISO strings, not Dates).
 */
export async function cachedJson<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
  try {
    const hit = await redis().get(key);
    if (hit !== null) return (JSON.parse(hit) as { v: T }).v;
  } catch (err) {
    console.warn("[cache] read failed", key, err);
  }
  const value = await load();
  try {
    await redis().set(key, JSON.stringify({ v: value }), "EX", ttlSeconds);
  } catch (err) {
    console.warn("[cache] write failed", key, err);
  }
  return value;
}
