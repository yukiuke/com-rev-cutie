import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { appBaseUrl, clientIp, rateLimitSubject } from "@/lib/api";
import { buildSteamLoginUrl, STEAM_STATE_COOKIE } from "@/lib/auth/steam";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { rateLimit } from "@/lib/rateLimit";
import { findIpBan } from "@/lib/services/access";

export async function GET(req: Request) {
  if (!env().AUTH_STEAM_ENABLED) return new NextResponse(null, { status: 404 });

  const base = appBaseUrl(req);
  const rl = await rateLimit("steamLogin", rateLimitSubject(req));
  if (!rl.allowed) return NextResponse.redirect(new URL("/signin?error=steam", base), 303);
  if (await findIpBan(db(), clientIp(req))) return NextResponse.redirect(new URL("/signin?error=banned", base), 303);

  const state = randomBytes(32).toString("hex");
  const res = NextResponse.redirect(buildSteamLoginUrl(base, state), 302);
  res.cookies.set(STEAM_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: base.startsWith("https:"),
    path: "/api/auth/steam",
    maxAge: 600,
  });
  return res;
}
