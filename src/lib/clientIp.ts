import { isIP } from "node:net";

/**
 * Picks the client IP from `X-Forwarded-For` given how many trusted proxies sit in
 * front of the app. Each proxy appends the address it saw, so the client is the
 * entry `hops` from the right; anything further left is client-controlled.
 * Returns null when no proxy is trusted or the header is missing/malformed.
 */
export function resolveClientIp(forwardedFor: string | null | undefined, hops: number): string | null {
  if (!forwardedFor || hops < 1) return null;
  const parts = forwardedFor
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const candidate = parts[parts.length - hops];
  return candidate ? normalizeIp(candidate) : null;
}

export function normalizeIp(raw: string): string | null {
  let ip = raw.trim();
  if (ip.startsWith("[") && ip.includes("]")) ip = ip.slice(1, ip.indexOf("]"));
  else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(ip)) ip = ip.slice(0, ip.lastIndexOf(":"));
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) ip = mapped[1]!;
  return isIP(ip) ? ip.toLowerCase() : null;
}
