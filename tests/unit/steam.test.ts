import { describe, expect, it, vi } from "vitest";
import {
  buildSteamLoginUrl,
  fetchSteamProfile,
  STEAM_OPENID_ENDPOINT,
  steamCallbackSchema,
  steamCustomUrl,
  steamReturnTo,
  validateSteamAssertion,
  verifyWithSteam,
  type FetchLike,
  type SteamCallbackParams,
} from "@/lib/auth/steam";
import { STEAM_BASE as BASE, STEAM_NOW as NOW, STEAM_STATE as STATE, steamParams } from "../fixtures/steam";

const validate = (p: SteamCallbackParams) =>
  validateSteamAssertion(p, { returnTo: steamReturnTo(BASE, STATE), now: NOW });

const respond = (body: string, status = 200): FetchLike => vi.fn(async () => new Response(body, { status }));

describe("buildSteamLoginUrl", () => {
  it("targets the Steam endpoint with identifier_select and our callback", () => {
    const url = new URL(buildSteamLoginUrl(`${BASE}/`, STATE));
    expect(`${url.origin}${url.pathname}`).toBe(STEAM_OPENID_ENDPOINT);
    const q = url.searchParams;
    expect(q.get("openid.mode")).toBe("checkid_setup");
    expect(q.get("openid.realm")).toBe(BASE);
    expect(q.get("openid.return_to")).toBe(`${BASE}/api/auth/steam/callback?state=${STATE}`);
    expect(q.get("openid.claimed_id")).toBe("http://specs.openid.net/auth/2.0/identifier_select");
    expect(q.get("openid.identity")).toBe(q.get("openid.claimed_id"));
  });
});

describe("steamCallbackSchema", () => {
  it("accepts a Steam response and rejects unknown or malformed params", () => {
    expect(steamCallbackSchema.safeParse(steamParams()).success).toBe(true);
    expect(steamCallbackSchema.safeParse({ ...steamParams(), "openid.extra": "x" }).success).toBe(false);
    expect(steamCallbackSchema.safeParse(steamParams({ state: "short" })).success).toBe(false);
  });
});

describe("validateSteamAssertion", () => {
  it("returns the SteamID64 for a valid assertion", () => {
    expect(validate(steamParams())).toEqual({ ok: true, steamId: "76561197960435530" });
  });

  it.each([
    ["bad_mode", { "openid.mode": "cancel" }],
    ["bad_endpoint", { "openid.op_endpoint": "https://evil.example/openid/login" }],
    ["bad_return_to", { "openid.return_to": steamReturnTo("https://evil.example", STATE) }],
    ["bad_return_to", { "openid.return_to": steamReturnTo(BASE, "cd".repeat(32)) }],
    [
      "bad_claimed_id",
      {
        "openid.claimed_id": "https://evil.example/openid/id/76561197960435530",
        "openid.identity": "https://evil.example/openid/id/76561197960435530",
      },
    ],
    [
      "bad_claimed_id",
      {
        "openid.claimed_id": "https://steamcommunity.com/openid/id/123",
        "openid.identity": "https://steamcommunity.com/openid/id/123",
      },
    ],
    ["bad_claimed_id", { "openid.identity": "https://steamcommunity.com/openid/id/76561197960435531" }],
    ["unsigned_fields", { "openid.signed": "signed,op_endpoint,identity,return_to,response_nonce,assoc_handle" }],
    ["stale_nonce", { "openid.response_nonce": "2026-12-22T19:50:00Zold" }],
    ["stale_nonce", { "openid.response_nonce": "garbage" }],
  ] as const)("rejects %s", (error, overrides) => {
    expect(validate(steamParams(overrides))).toEqual({ ok: false, error });
  });
});

describe("verifyWithSteam", () => {
  it("POSTs check_authentication to the fixed endpoint", async () => {
    const fetchImpl = respond("ns:http://specs.openid.net/auth/2.0\nis_valid:true\n");
    expect(await verifyWithSteam(steamParams(), fetchImpl)).toBe(true);
    const [url, init] = vi.mocked(fetchImpl).mock.calls[0]!;
    expect(url).toBe(STEAM_OPENID_ENDPOINT);
    const body = init?.body as URLSearchParams;
    expect(body.get("openid.mode")).toBe("check_authentication");
    expect(body.get("openid.sig")).toBe("c2lnbmF0dXJl");
    expect(body.has("state")).toBe(false);
    expect(init?.redirect).toBe("error");
  });

  it("fails closed on is_valid:false, HTTP errors, and network errors", async () => {
    expect(await verifyWithSteam(steamParams(), respond("is_valid:false\n"))).toBe(false);
    expect(await verifyWithSteam(steamParams(), respond("is_valid:true\n", 500))).toBe(false);
    expect(await verifyWithSteam(steamParams(), respond("xis_valid:true\n"))).toBe(false);
    const broken: FetchLike = async () => {
      throw new Error("offline");
    };
    expect(await verifyWithSteam(steamParams(), broken)).toBe(false);
  });
});

describe("steamCustomUrl", () => {
  it("extracts vanity handles and ignores numeric profile URLs", () => {
    expect(steamCustomUrl("https://steamcommunity.com/id/rinfgc/")).toBe("rinfgc");
    expect(steamCustomUrl("https://steamcommunity.com/profiles/76561197960435530/")).toBeNull();
    expect(steamCustomUrl("https://evil.example/id/rinfgc/")).toBeNull();
    expect(steamCustomUrl(undefined)).toBeNull();
  });
});

describe("fetchSteamProfile", () => {
  it("reads public profile fields and tolerates private or failed lookups", async () => {
    const id = "76561197960435530";
    const ok = respond(
      JSON.stringify({
        response: {
          players: [
            {
              steamid: id,
              personaname: "Rin",
              timecreated: 1063407589,
              profileurl: "https://steamcommunity.com/id/rinfgc/",
            },
          ],
        },
      }),
    );
    expect(await fetchSteamProfile(id, "key", ok)).toEqual({
      personaName: "Rin",
      customUrl: "rinfgc",
      timeCreated: 1063407589,
    });
    expect(await fetchSteamProfile(id, "key", respond(JSON.stringify({ response: { players: [] } })))).toBeNull();
    expect(await fetchSteamProfile(id, "key", respond("nope", 403))).toBeNull();
  });
});
