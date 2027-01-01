import { STEAM_OPENID_ENDPOINT, steamReturnTo, type SteamCallbackParams } from "@/lib/auth/steam";

export const STEAM_BASE = "http://localhost:3000";
export const STEAM_STATE = "ab".repeat(32);
export const STEAM_NOW = Date.parse("2026-12-22T20:00:00Z");

export const claimedId = (steamId: string) => `https://steamcommunity.com/openid/id/${steamId}`;

export function steamParams(overrides: Partial<SteamCallbackParams> = {}): SteamCallbackParams {
  const claimed = claimedId("76561197960435530");
  return {
    state: STEAM_STATE,
    "openid.ns": "http://specs.openid.net/auth/2.0",
    "openid.mode": "id_res",
    "openid.op_endpoint": STEAM_OPENID_ENDPOINT,
    "openid.claimed_id": claimed,
    "openid.identity": claimed,
    "openid.return_to": steamReturnTo(STEAM_BASE, STEAM_STATE),
    "openid.response_nonce": "2026-12-22T19:59:00ZqH3aZp",
    "openid.assoc_handle": "1234567890",
    "openid.signed": "signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle",
    "openid.sig": "c2lnbmF0dXJl",
    ...overrides,
  };
}
