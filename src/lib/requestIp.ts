import { headers } from "next/headers";
import { resolveClientIp } from "@/lib/clientIp";
import { env } from "@/lib/env";

type HeaderSource = { headers: { get(name: string): string | null } };

/** Trusted client IP (see TRUSTED_PROXY_HOPS), or null when it can't be determined. */
export function clientIp(req: HeaderSource): string | null {
  return resolveClientIp(req.headers.get("x-forwarded-for"), env().TRUSTED_PROXY_HOPS);
}

/** Rate-limit bucket: the trusted IP, else a best-effort (spoofable) hint so buckets stay per-client. */
export function rateLimitSubject(req: HeaderSource): string {
  return (
    clientIp(req) ??
    (req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local")
  );
}

/** Client IP for server actions and Auth.js callbacks, which only see `next/headers`. */
export async function requestIp(): Promise<string | null> {
  try {
    return clientIp({ headers: await headers() });
  } catch {
    return null;
  }
}
