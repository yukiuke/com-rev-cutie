import type { z } from "zod";
import { env } from "@/lib/env";

export const FORGE_TIMEOUT_MS = 10_000;

/** Descriptive UA (Wikidata and GitHub ask for one); includes the site URL when configured. */
export function userAgent(): string {
  const site = env().AUTH_URL;
  return `com-rev-cutie/0.1 (${site ? `+${site}; ` : ""}project catalog bot)`;
}

export class UpstreamError extends Error {
  constructor(
    public host: string,
    public status: number,
  ) {
    super(`GET ${host} failed: ${status}`);
  }
}

interface FetchOpts {
  method?: "GET" | "POST";
  body?: string;
  timeoutMs?: number;
}

/**
 * JSON fetch for fixed, code-built API URLs. Redirects are refused, responses
 * are schema-checked, and a 404 is reported as `null` rather than an error.
 */
export async function getJson<T>(
  url: string,
  schema: z.ZodType<T>,
  headers: Record<string, string> = {},
  opts: FetchOpts = {},
): Promise<T | null> {
  const res = await fetch(url, {
    method: opts.method ?? "GET",
    body: opts.body,
    headers: { Accept: "application/json", "User-Agent": userAgent(), ...headers },
    signal: AbortSignal.timeout(opts.timeoutMs ?? FORGE_TIMEOUT_MS),
    redirect: "error",
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new UpstreamError(new URL(url).host, res.status);
  return schema.parse(await res.json());
}

/** Text fetch that stops reading after `maxBytes` (README excerpts). Null on 404. */
export async function getTextExcerpt(
  url: string,
  headers: Record<string, string>,
  maxBytes: number,
): Promise<string | null> {
  const res = await fetch(url, {
    headers: { "User-Agent": userAgent(), ...headers },
    signal: AbortSignal.timeout(FORGE_TIMEOUT_MS),
    redirect: "error",
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new UpstreamError(new URL(url).host, res.status);
  if (!res.body) return null;

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  await reader.cancel().catch(() => {});
  const buf = new Uint8Array(Math.min(total, maxBytes));
  let offset = 0;
  for (const c of chunks) {
    const take = Math.min(c.byteLength, buf.byteLength - offset);
    buf.set(c.subarray(0, take), offset);
    offset += take;
    if (offset >= buf.byteLength) break;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(buf);
}
