import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { appBaseUrl, clientIp, rateLimitSubject } from "@/lib/api";
import { sessionCookie } from "@/lib/auth/session";
import { STEAM_STATE_COOKIE, steamCallbackSchema } from "@/lib/auth/steam";
import { completeSteamSignIn, SteamSignInError } from "@/lib/auth/steamSignIn";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { rateLimit } from "@/lib/rateLimit";
import { redis } from "@/lib/redis";
import { findIpBan } from "@/lib/services/access";
import { getSiteSettings } from "@/lib/settings";

export async function GET(req: NextRequest) {
  const e = env();
  if (!e.AUTH_STEAM_ENABLED) return new NextResponse(null, { status: 404 });

  const base = appBaseUrl(req);
  const secure = base.startsWith("https:");
  const currentUserId = (await auth().catch(() => null))?.user?.id ?? null;
  // Signed-in users arrive here from Linked accounts, so send them back there.
  const returnPath = currentUserId ? "/settings/accounts" : "/";
  const errorPath = currentUserId ? "/settings/accounts" : "/signin";

  const fail = (code: "steam" | "steam_linked" | "banned" | "closed" = "steam") => {
    const res = NextResponse.redirect(new URL(`${errorPath}?error=${code}`, base), 303);
    res.cookies.delete({ name: STEAM_STATE_COOKIE, path: "/api/auth/steam" });
    return res;
  };

  const ip = clientIp(req);
  const rl = await rateLimit("steamLogin", rateLimitSubject(req));
  if (!rl.allowed) return fail();
  if (await findIpBan(db(), ip)) return fail("banned");

  const parsed = steamCallbackSchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return fail();

  try {
    const result = await completeSteamSignIn(db(), redis(), {
      params: parsed.data,
      stateCookie: req.cookies.get(STEAM_STATE_COOKIE)?.value,
      baseUrl: base,
      currentUserId,
      steamApiKey: e.STEAM_WEB_API_KEY,
      registrationsOpen: (await getSiteSettings()).registrationsOpen,
      ip,
    });

    const res = NextResponse.redirect(new URL(returnPath, base), 303);
    const cookie = sessionCookie(result.token, result.expires, secure);
    res.cookies.set(cookie.name, cookie.value, cookie.options);
    res.cookies.delete({ name: STEAM_STATE_COOKIE, path: "/api/auth/steam" });
    return res;
  } catch (err) {
    if (err instanceof SteamSignInError) {
      console.warn("[auth] steam sign-in rejected:", err.code);
      const code = { already_linked: "steam_linked", banned: "banned", registrations_closed: "closed" } as const;
      return fail(code[err.code as keyof typeof code] ?? "steam");
    }
    console.error("[auth] steam sign-in error", err);
    return fail();
  }
}
