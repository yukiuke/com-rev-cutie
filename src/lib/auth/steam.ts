import { z } from "zod";

/** The only OpenID endpoint we redirect to or POST verification requests to. */
export const STEAM_OPENID_ENDPOINT = "https://steamcommunity.com/openid/login";
export const STEAM_CALLBACK_PATH = "/api/auth/steam/callback";
export const STEAM_STATE_COOKIE = "steam_oidc_state";

const OPENID_NS = "http://specs.openid.net/auth/2.0";
const IDENTIFIER_SELECT = "http://specs.openid.net/auth/2.0/identifier_select";
const CLAIMED_ID_RE = /^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/;
const NONCE_TIME_RE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)/;
const REQUIRED_SIGNED = ["op_endpoint", "claimed_id", "identity", "return_to", "response_nonce", "assoc_handle"];
export const NONCE_MAX_AGE_MS = 5 * 60_000;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function steamReturnTo(baseUrl: string, state: string): string {
  const url = new URL(STEAM_CALLBACK_PATH, baseUrl);
  url.searchParams.set("state", state);
  return url.toString();
}

export function buildSteamLoginUrl(baseUrl: string, state: string): string {
  const url = new URL(STEAM_OPENID_ENDPOINT);
  url.search = new URLSearchParams({
    "openid.ns": OPENID_NS,
    "openid.mode": "checkid_setup",
    "openid.return_to": steamReturnTo(baseUrl, state),
    "openid.realm": new URL(baseUrl).origin,
    "openid.identity": IDENTIFIER_SELECT,
    "openid.claimed_id": IDENTIFIER_SELECT,
  }).toString();
  return url.toString();
}

const param = z.string().min(1).max(512);

export const steamCallbackSchema = z.strictObject({
  state: z.string().regex(/^[a-f0-9]{64}$/),
  "openid.ns": z.literal(OPENID_NS),
  "openid.mode": param,
  "openid.op_endpoint": param,
  "openid.claimed_id": param,
  "openid.identity": param,
  "openid.return_to": z.string().min(1).max(1024),
  "openid.response_nonce": param,
  "openid.assoc_handle": param,
  "openid.signed": param,
  "openid.sig": param,
});

export type SteamCallbackParams = z.infer<typeof steamCallbackSchema>;

export type SteamAssertionError =
  | "bad_mode"
  | "bad_endpoint"
  | "bad_return_to"
  | "bad_claimed_id"
  | "unsigned_fields"
  | "stale_nonce";

export type SteamAssertionResult = { ok: true; steamId: string } | { ok: false; error: SteamAssertionError };

export function validateSteamAssertion(
  params: SteamCallbackParams,
  expected: { returnTo: string; now?: number },
): SteamAssertionResult {
  if (params["openid.mode"] !== "id_res") return { ok: false, error: "bad_mode" };
  if (params["openid.op_endpoint"] !== STEAM_OPENID_ENDPOINT) return { ok: false, error: "bad_endpoint" };
  if (params["openid.return_to"] !== expected.returnTo) return { ok: false, error: "bad_return_to" };

  const match = CLAIMED_ID_RE.exec(params["openid.claimed_id"]);
  if (!match?.[1] || params["openid.identity"] !== params["openid.claimed_id"]) {
    return { ok: false, error: "bad_claimed_id" };
  }

  const signed = new Set(params["openid.signed"].split(","));
  if (!REQUIRED_SIGNED.every((f) => signed.has(f))) return { ok: false, error: "unsigned_fields" };

  const issued = NONCE_TIME_RE.exec(params["openid.response_nonce"])?.[1];
  const issuedAt = issued ? Date.parse(issued) : Number.NaN;
  if (!Number.isFinite(issuedAt) || Math.abs((expected.now ?? Date.now()) - issuedAt) > NONCE_MAX_AGE_MS) {
    return { ok: false, error: "stale_nonce" };
  }

  return { ok: true, steamId: match[1] };
}

/** Asks Steam to confirm the signature on the assertion (OpenID 2.0 stateless verification). */
export async function verifyWithSteam(params: SteamCallbackParams, fetchImpl: FetchLike = fetch): Promise<boolean> {
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key.startsWith("openid.")) body.set(key, value);
  }
  body.set("openid.mode", "check_authentication");
  try {
    const res = await fetchImpl(STEAM_OPENID_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return false;
    return (await res.text()).split("\n").some((line) => line.trim() === "is_valid:true");
  } catch {
    return false;
  }
}

const playerSummaries = z.object({
  response: z.object({
    players: z.array(
      z.object({
        steamid: z.string(),
        personaname: z.string().optional(),
        timecreated: z.number().optional(),
        profileurl: z.string().optional(),
      }),
    ),
  }),
});

const CUSTOM_URL_RE = /^https:\/\/steamcommunity\.com\/id\/([A-Za-z0-9_-]{2,32})\/$/;

/** Steam's unique vanity handle, if the user set one; `/profiles/<id>/` URLs yield null. */
export function steamCustomUrl(profileUrl: string | undefined): string | null {
  return (profileUrl && CUSTOM_URL_RE.exec(profileUrl)?.[1]) || null;
}

export interface SteamProfile {
  personaName: string | null;
  customUrl: string | null;
  timeCreated: number | null;
}

/** Public-profile enrichment; private profiles or API failures return null. */
export async function fetchSteamProfile(
  steamId: string,
  apiKey: string,
  fetchImpl: FetchLike = fetch,
): Promise<SteamProfile | null> {
  const url = new URL("https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/");
  url.searchParams.set("key", apiKey);
  url.searchParams.set("steamids", steamId);
  try {
    const res = await fetchImpl(url.toString(), { redirect: "error", signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const parsed = playerSummaries.safeParse(await res.json());
    const player = parsed.success ? parsed.data.response.players.find((p) => p.steamid === steamId) : undefined;
    if (!player) return null;
    return {
      personaName: player.personaname ?? null,
      customUrl: steamCustomUrl(player.profileurl),
      timeCreated: player.timecreated ?? null,
    };
  } catch {
    return null;
  }
}
