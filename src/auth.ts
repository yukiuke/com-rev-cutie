import NextAuth, { type NextAuthConfig } from "next-auth";
import type { Provider } from "next-auth/providers";
import Discord from "next-auth/providers/discord";
import GitHub from "next-auth/providers/github";
import GitLab from "next-auth/providers/gitlab";
import Nodemailer from "next-auth/providers/nodemailer";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { accounts, sessions, users, verificationTokens, type VerificationTier } from "@db/schema";
import { applySignIn } from "@/lib/auth/applySignIn";
import { SESSION_MAX_AGE_S } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { env } from "@/lib/env";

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

export const { handlers, auth, signIn, signOut } = NextAuth((): NextAuthConfig => {
  const database = db();
  return {
    adapter: DrizzleAdapter(database, {
      usersTable: users,
      accountsTable: accounts,
      sessionsTable: sessions,
      verificationTokensTable: verificationTokens,
    }),
    providers: providers(),
    session: { strategy: "database", maxAge: SESSION_MAX_AGE_S },
    secret: env().AUTH_SECRET,
    trustHost: true,
    pages: { signIn: "/signin", error: "/signin" },
    callbacks: {
      session({ session, user }) {
        const u = user as typeof user & { tier: VerificationTier; username: string; isModerator: boolean };
        session.user.id = u.id;
        session.user.tier = u.tier;
        session.user.username = u.username;
        session.user.isModerator = u.isModerator;
        return session;
      },
    },
    events: {
      async signIn({ user, account, profile }) {
        if (!user.id) return;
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
