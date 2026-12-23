import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { loadActor, MutationError, type Actor } from "@/lib/services/mutations";

export function jsonError(status: number, error: string, details?: unknown) {
  return NextResponse.json({ error, ...(details ? { details } : {}) }, { status });
}

export async function requireActor(): Promise<Actor> {
  const session = await auth();
  if (!session?.user?.id) throw new MutationError(401, "Sign in required.");
  const actor = await loadActor(db(), session.user.id);
  if (!actor) throw new MutationError(401, "Sign in required.");
  return actor;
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

export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
}
