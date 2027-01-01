import { timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Redis } from "ioredis";
import { accounts, users } from "@db/schema";
import type { Database } from "@/lib/db";
import { recordIpEvent } from "@/lib/services/access";
import { loadActiveBan } from "@/lib/services/mutations";
import { applySignIn } from "./applySignIn";
import { createDatabaseSession } from "./session";
import {
  fetchSteamProfile,
  NONCE_MAX_AGE_MS,
  steamReturnTo,
  validateSteamAssertion,
  verifyWithSteam,
  type FetchLike,
  type SteamAssertionError,
  type SteamCallbackParams,
} from "./steam";

export type SteamSignInErrorCode =
  | SteamAssertionError
  | "bad_state"
  | "replayed_nonce"
  | "not_verified"
  | "already_linked"
  | "banned"
  | "registrations_closed";

export class SteamSignInError extends Error {
  constructor(public readonly code: SteamSignInErrorCode) {
    super(`Steam sign-in failed: ${code}`);
  }
}

export interface SteamSignInInput {
  params: SteamCallbackParams;
  stateCookie: string | undefined;
  baseUrl: string;
  /** User already signed in via another provider; Steam gets linked to them. */
  currentUserId: string | null;
  steamApiKey?: string;
  /** When false, unknown Steam accounts can't create a new user (linking still works). */
  registrationsOpen?: boolean;
  /** Trusted client IP, recorded for moderation. */
  ip?: string | null;
  fetchImpl?: FetchLike;
  now?: number;
}

function sameState(a: string, b: string | undefined): boolean {
  if (!b || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

async function resolveUser(
  db: Database,
  steamId: string,
  currentUserId: string | null,
  name: string | null,
  registrationsOpen: boolean,
): Promise<string> {
  return db.transaction(async (tx) => {
    const [linked] = await tx
      .select({ userId: accounts.userId })
      .from(accounts)
      .where(and(eq(accounts.provider, "steam"), eq(accounts.providerAccountId, steamId)))
      .limit(1);
    if (linked) {
      if (currentUserId && linked.userId !== currentUserId) throw new SteamSignInError("already_linked");
      return linked.userId;
    }

    let userId = currentUserId;
    if (!userId) {
      if (!registrationsOpen) throw new SteamSignInError("registrations_closed");
      const [created] = await tx.insert(users).values({ name }).returning({ id: users.id });
      userId = created!.id;
    }
    await tx.insert(accounts).values({ userId, type: "oauth", provider: "steam", providerAccountId: steamId });
    return userId;
  });
}

/**
 * Verifies a Steam OpenID 2.0 callback and signs the user in by writing the same
 * users/accounts/sessions rows the Auth.js Drizzle adapter would.
 */
export async function completeSteamSignIn(
  db: Database,
  redis: Redis,
  input: SteamSignInInput,
): Promise<{ userId: string; token: string; expires: Date }> {
  const { params } = input;
  if (!sameState(params.state, input.stateCookie)) throw new SteamSignInError("bad_state");

  const assertion = validateSteamAssertion(params, {
    returnTo: steamReturnTo(input.baseUrl, params.state),
    now: input.now,
  });
  if (!assertion.ok) throw new SteamSignInError(assertion.error);

  const fresh = await redis.set(
    `steam:nonce:${params["openid.response_nonce"]}`,
    "1",
    "PX",
    NONCE_MAX_AGE_MS * 2,
    "NX",
  );
  if (fresh !== "OK") throw new SteamSignInError("replayed_nonce");

  if (!(await verifyWithSteam(params, input.fetchImpl))) throw new SteamSignInError("not_verified");

  const steamProfile = input.steamApiKey
    ? await fetchSteamProfile(assertion.steamId, input.steamApiKey, input.fetchImpl)
    : null;

  const userId = await resolveUser(
    db,
    assertion.steamId,
    input.currentUserId,
    steamProfile?.personaName ?? null,
    input.registrationsOpen ?? true,
  );
  if (await loadActiveBan(db, userId)) throw new SteamSignInError("banned");
  await applySignIn(
    db,
    userId,
    "steam",
    {
      steamid: assertion.steamId,
      personaname: steamProfile?.personaName,
      customurl: steamProfile?.customUrl,
      timecreated: steamProfile?.timeCreated,
    },
    undefined,
  );
  await recordIpEvent(db, userId, input.ip, "sign_in");
  const session = await createDatabaseSession(db, userId);
  return { userId, ...session };
}
