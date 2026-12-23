import { randomBytes } from "node:crypto";
import { sessions } from "@db/schema";
import type { Database } from "@/lib/db";

export const SESSION_MAX_AGE_S = 30 * 24 * 60 * 60;

export async function createDatabaseSession(
  db: Database,
  userId: string,
  now = Date.now(),
): Promise<{ token: string; expires: Date }> {
  const token = randomBytes(32).toString("hex");
  const expires = new Date(now + SESSION_MAX_AGE_S * 1000);
  await db.insert(sessions).values({ sessionToken: token, userId, expires });
  return { token, expires };
}

/** Mirrors `defaultCookies` in @auth/core so `auth()` reads sessions we create. */
export function sessionCookie(token: string, expires: Date, secure: boolean) {
  return {
    name: `${secure ? "__Secure-" : ""}authjs.session-token`,
    value: token,
    options: { httpOnly: true, sameSite: "lax" as const, path: "/", secure, expires },
  };
}
