import NextAuth, { type NextAuthConfig } from "next-auth";
import type { Provider } from "next-auth/providers";
import Discord from "next-auth/providers/discord";
import GitHub from "next-auth/providers/github";
import GitLab from "next-auth/providers/gitlab";
import Nodemailer from "next-auth/providers/nodemailer";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { accounts, sessions, users, verificationTokens, type UserRole, type VerificationTier } from "@db/schema";
import { and, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";
import { applySignIn } from "@/lib/auth/applySignIn";
import { SESSION_MAX_AGE_S } from "@/lib/auth/session";
import { db, type Database } from "@/lib/db";
import { env } from "@/lib/env";
import { requestIp } from "@/lib/requestIp";
import { findIpBan, recordIpEvent } from "@/lib/services/access";
import { loadActiveBan } from "@/lib/services/mutations";
import { getSiteSettings } from "@/lib/settings";

function providers(): Provider[] {
  const e = env();
  const list: Provider[] = [];
  if (e.AUTH_GITHUB_ID && e.AUTH_GITHUB_SECRET) {
    list.push(GitHub({ clientId: e.AUTH_GITHUB_ID, clientSecret: e.AUTH_GITHUB_SECRET }));
  }
  if (e.AUTH_GITLAB_ID && e.AUTH_GITLAB_SECRET) {
    list.push(
      GitLab({
        clientId: e.AUTH_GITLAB_ID,
        clientSecret: e.AUTH_GITLAB_SECRET,
        authorization: { params: { scope: "read_user read_api" } },
      }),
    );
  }
  if (e.AUTH_DISCORD_ID && e.AUTH_DISCORD_SECRET) {
    list.push(Discord({ clientId: e.AUTH_DISCORD_ID, clientSecret: e.AUTH_DISCORD_SECRET }));
  }
  if (e.EMAIL_SERVER) {
    list.push(Nodemailer({ server: e.EMAIL_SERVER, from: e.EMAIL_FROM }));
  } else if (e.NODE_ENV !== "production") {
    list.push(
      Nodemailer({
        server: { jsonTransport: true },
        from: e.EMAIL_FROM ?? "dev@localhost",
        async sendVerificationRequest({ identifier, url }) {
          console.log(`[auth] magic link for ${identifier}: ${url}`);
        },
      }),
    );
  }
  return list;
}

/** Existing user for this sign-in attempt, if any (linked account, else verified email). */
async function existingUserId(
  database: Database,
  account: { provider: string; providerAccountId: string; type: string } | null | undefined,
  email: string | null | undefined,
): Promise<string | null> {
  if (account) {
    const [linked] = await database
      .select({ userId: accounts.userId })
      .from(accounts)
      .where(and(eq(accounts.provider, account.provider), eq(accounts.providerAccountId, account.providerAccountId)))
      .limit(1);
    if (linked) return linked.userId;
  }
  if (account?.type === "email" && email) {
    const [u] = await database.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (u) return u.id;
  }
  return null;
}

/** Linking a provider from Linked accounts isn't a new registration. */
async function hasLiveSession(database: Database): Promise<boolean> {
  const jar = await cookies();
  const token = jar.get("__Secure-authjs.session-token")?.value ?? jar.get("authjs.session-token")?.value;
  if (!token) return false;
  const [row] = await database
    .select({ userId: sessions.userId })
    .from(sessions)
    .where(and(eq(sessions.sessionToken, token), gt(sessions.expires, new Date())))
    .limit(1);
  return !!row;
}

export const { handlers, auth, signIn, signOut } = NextAuth((): NextAuthConfig => {
  const database = db();
  const adapter = DrizzleAdapter(database, {
    usersTable: users,
    accountsTable: accounts,
    sessionsTable: sessions,
    verificationTokensTable: verificationTokens,
  });
  return {
    adapter: {
      ...adapter,
      async createUser(data) {
        if (!(await getSiteSettings(database)).registrationsOpen) {
          throw new Error("Registrations are closed.");
        }
        return adapter.createUser!(data);
      },
    },
    providers: providers(),
    session: { strategy: "database", maxAge: SESSION_MAX_AGE_S },
    secret: env().AUTH_SECRET,
    trustHost: true,
    pages: { signIn: "/signin", error: "/signin" },
    callbacks: {
      async signIn({ user, account }) {
        if (await findIpBan(database, await requestIp())) return "/signin?error=banned";
        const userId = await existingUserId(database, account, user.email);
        if (userId && (await loadActiveBan(database, userId))) return "/signin?error=banned";
        if (!userId && !(await getSiteSettings(database)).registrationsOpen && !(await hasLiveSession(database))) {
          return "/signin?error=closed";
        }
        return true;
      },
      session({ session, user }) {
        const u = user as typeof user & { tier: VerificationTier; username: string; role: UserRole };
        session.user.id = u.id;
        session.user.tier = u.tier;
        session.user.username = u.username;
        session.user.role = u.role;
        return session;
      },
    },
    events: {
      async signIn({ user, account, profile }) {
        if (!user.id) return;
        await recordIpEvent(database, user.id, await requestIp(), "sign_in");
        try {
          await applySignIn(database, user.id, account?.provider, profile, account?.access_token);
        } catch (err) {
          console.error("[auth] tier assignment failed", err);
        }
      },
    },
  };
});

export function configuredProviders(): { id: string; name: string }[] {
  return providers().map((p) => {
    const cfg = typeof p === "function" ? p() : p;
    return { id: cfg.id, name: cfg.name };
  });
}
