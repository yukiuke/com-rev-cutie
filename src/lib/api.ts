import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { clientIp } from "@/lib/requestIp";
import { assertIpAllowed } from "@/lib/services/access";
import { assertNotBanned, loadActor, MutationError, type Actor } from "@/lib/services/mutations";
import { assertWritable } from "@/lib/settings";

export function jsonError(status: number, error: string, details?: unknown) {
  return NextResponse.json({ error, ...(details ? { details } : {}) }, { status });
}

/** Loads the signed-in actor and applies IP bans, user bans and read-only mode. */
export async function requireActor(req: Request): Promise<Actor> {
  return gatedActor(clientIp(req));
}

/** Shared gate for API routes and server actions. */
export async function gatedActor(ip: string | null, opts: { allowReadOnly?: boolean } = {}): Promise<Actor> {
  await assertIpAllowed(db(), ip);
  const session = await auth();
  if (!session?.user?.id) throw new MutationError(401, "Sign in required.");
  const actor = await loadActor(db(), session.user.id);
  if (!actor) throw new MutationError(401, "Sign in required.");
  assertNotBanned(actor);
  if (!opts.allowReadOnly) await assertWritable(actor);
  return { ...actor, ip };
}

/** Requires a JSON content type so cross-origin simple requests (forms) can't reach mutations. */
export async function readJson<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new MutationError(400, "Content-Type must be application/json.");
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new MutationError(400, "Malformed JSON body.");
  }
  return schema.parse(body);
}

export function handleRouteError(err: unknown) {
  if (err instanceof MutationError) return jsonError(err.status, err.message);
  if (err instanceof z.ZodError) return jsonError(400, "Validation failed.", z.flattenError(err));
  console.error("[api] unexpected error", err);
  return jsonError(500, "Internal error.");
}

/** Public origin of the site; AUTH_URL wins so proxied requests don't leak internal hosts. */
export function appBaseUrl(req: Request): string {
  return new URL(env().AUTH_URL ?? req.url).origin;
}

export { clientIp, rateLimitSubject, requestIp } from "@/lib/requestIp";
