import { randomBytes, randomInt } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { accounts, sessions, users } from "@db/schema";
import { db, sql } from "@/lib/db";
import { redis } from "@/lib/redis";
import { STEAM_OPENID_ENDPOINT, type FetchLike } from "@/lib/auth/steam";
import { completeSteamSignIn, SteamSignInError, type SteamSignInErrorCode } from "@/lib/auth/steamSignIn";
import { claimedId, STEAM_BASE, STEAM_NOW, STEAM_STATE, steamParams } from "../fixtures/steam";

const run = randomBytes(3).toString("hex");
const userIds: string[] = [];
let nonceSeq = 0;

const newSteamId = () => `7656119${String(randomInt(0, 1e10)).padStart(10, "0")}`;
const newNonce = () => `2026-12-22T19:59:00Z${run}-${++nonceSeq}`;

function steamStub(opts: { valid?: boolean; personaName?: string; customUrl?: string } = {}): FetchLike {
  return async (url) => {
    if (url === STEAM_OPENID_ENDPOINT) return new Response(`is_valid:${opts.valid ?? true}\n`);
    const steamid = new URL(url).searchParams.get("steamids");
    const profileurl = opts.customUrl
      ? `https://steamcommunity.com/id/${opts.customUrl}/`
      : `https://steamcommunity.com/profiles/${steamid}/`;
    return Response.json({
      response: { players: [{ steamid, personaname: opts.personaName, timecreated: 1263407589, profileurl }] },
    });
  };
}

async function signIn(
  steamId: string,
  opts: {
    nonce?: string;
    currentUserId?: string | null;
    stateCookie?: string;
    fetchImpl?: FetchLike;
    steamApiKey?: string;
  } = {},
) {
  const result = await completeSteamSignIn(db(), redis(), {
    params: steamParams({
      "openid.claimed_id": claimedId(steamId),
      "openid.identity": claimedId(steamId),
      "openid.response_nonce": opts.nonce ?? newNonce(),
    }),
    stateCookie: opts.stateCookie ?? STEAM_STATE,
    baseUrl: STEAM_BASE,
    currentUserId: opts.currentUserId ?? null,
    steamApiKey: opts.steamApiKey,
    fetchImpl: opts.fetchImpl ?? steamStub(),
    now: STEAM_NOW,
  });
  if (!userIds.includes(result.userId)) userIds.push(result.userId);
  return result;
}

async function expectCode(p: Promise<unknown>, code: SteamSignInErrorCode) {
  const err = await p.catch((e: unknown) => e);
  expect(err).toBeInstanceOf(SteamSignInError);
  expect((err as SteamSignInError).code).toBe(code);
}

const steamAccount = (steamId: string) =>
  db()
    .select()
    .from(accounts)
    .where(and(eq(accounts.provider, "steam"), eq(accounts.providerAccountId, steamId)));

afterAll(async () => {
  if (userIds.length) await db().delete(users).where(inArray(users.id, userIds));
  await sql().end();
  redis().disconnect();
});

describe("Steam sign-in", () => {
  const firstSteamId = newSteamId();

  it("creates a community-tier user, account link, and database session on first sign-in", async () => {
    const result = await signIn(firstSteamId);

    const [user] = await db().select().from(users).where(eq(users.id, result.userId));
    expect(user).toMatchObject({ tier: "tier_1_community", oauthProvider: "steam", oauthProviderId: firstSteamId });
    expect(user!.username).toMatch(/^user_/);

    const linked = await steamAccount(firstSteamId);
    expect(linked).toHaveLength(1);
    expect(linked[0]!.userId).toBe(result.userId);

    const [session] = await db().select().from(sessions).where(eq(sessions.sessionToken, result.token));
    expect(session?.userId).toBe(result.userId);
    expect(session!.expires.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
  });

  it("reuses the same user on repeat sign-in and rejects a replayed nonce", async () => {
    const nonce = newNonce();
    const first = await signIn(firstSteamId);
    const again = await signIn(firstSteamId, { nonce });
    expect(again.userId).toBe(first.userId);
    expect(again.token).not.toBe(first.token);
    await expectCode(signIn(firstSteamId, { nonce }), "replayed_nonce");
  });

  it("rejects a mismatched state cookie and unverified assertions without creating users", async () => {
    const steamId = newSteamId();
    await expectCode(signIn(steamId, { stateCookie: "cd".repeat(32) }), "bad_state");
    await expectCode(signIn(steamId, { stateCookie: "" }), "bad_state");
    await expectCode(signIn(steamId, { fetchImpl: steamStub({ valid: false }) }), "not_verified");
    expect(await steamAccount(steamId)).toHaveLength(0);
  });

  it("links Steam to the signed-in user without lowering their tier, and refuses to steal a linked account", async () => {
    const [existing] = await db()
      .insert(users)
      .values({
        username: `steamlink_${run}`,
        tier: "tier_2_developer",
        oauthProvider: "github",
        oauthProviderId: `it-steam-${run}`,
      })
      .returning();
    userIds.push(existing!.id);

    const steamId = newSteamId();
    const result = await signIn(steamId, { currentUserId: existing!.id });
    expect(result.userId).toBe(existing!.id);

    const [user] = await db().select().from(users).where(eq(users.id, existing!.id));
    expect(user).toMatchObject({ tier: "tier_2_developer", oauthProvider: "github", username: `steamlink_${run}` });

    await expectCode(signIn(firstSteamId, { currentUserId: existing!.id }), "already_linked");
  });

  it("adopts the public persona name and account age when a Web API key is configured", async () => {
    const steamId = newSteamId();
    const result = await signIn(steamId, {
      steamApiKey: "test-key",
      fetchImpl: steamStub({ personaName: `Rin ${run}` }),
    });
    const [user] = await db().select().from(users).where(eq(users.id, result.userId));
    expect(user).toMatchObject({ username: `rin_${run}`, name: `Rin ${run}` });
    expect(user!.oauthAccountCreatedAt?.getTime()).toBe(1263407589 * 1000);
    expect((await steamAccount(steamId))[0]?.login).toBe(`Rin ${run}`);
  });

  it("prefers the Steam custom URL over the display name for username and stored login", async () => {
    const steamId = newSteamId();
    const result = await signIn(steamId, {
      steamApiKey: "test-key",
      fetchImpl: steamStub({ personaName: "Anyone", customUrl: `rinfgc-${run}` }),
    });
    const [user] = await db().select().from(users).where(eq(users.id, result.userId));
    expect(user!.username).toBe(`rinfgc-${run}`);
    expect((await steamAccount(steamId))[0]?.login).toBe(`rinfgc-${run}`);
  });
});
