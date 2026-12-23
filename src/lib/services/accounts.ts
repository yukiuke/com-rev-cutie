import { and, eq, isNotNull } from "drizzle-orm";
import { accounts, projects, users } from "@db/schema";
import type { Database } from "@/lib/db";
import { MutationError, repoOwnerAccount } from "./mutations";

export const LINKABLE_PROVIDERS = ["github", "gitlab", "discord", "steam"] as const;
export type LinkableProvider = (typeof LINKABLE_PROVIDERS)[number];

export interface LinkedAccount {
  provider: string;
  login: string | null;
}

export async function listLinkedAccounts(
  db: Database,
  userId: string,
): Promise<{ accounts: LinkedAccount[]; verifiedEmail: string | null }> {
  const [user] = await db
    .select({ email: users.email, emailVerified: users.emailVerified })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const rows = await db
    .select({ provider: accounts.provider, login: accounts.login })
    .from(accounts)
    .where(eq(accounts.userId, userId))
    .orderBy(accounts.provider);
  return { accounts: rows, verifiedEmail: user?.emailVerified ? user.email : null };
}

/**
 * Disconnects a provider. Refuses to strand the user without a sign-in method, or to drop
 * the forge account that proves ownership of a project they maintain.
 */
export async function unlinkAccount(
  db: Database,
  userId: string,
  provider: LinkableProvider,
  opts: { emailSignInAvailable: boolean },
): Promise<void> {
  await db.transaction(async (tx) => {
    const linked = await tx
      .select({ provider: accounts.provider, login: accounts.login })
      .from(accounts)
      .where(eq(accounts.userId, userId));
    const target = linked.find((a) => a.provider === provider);
    if (!target) throw new MutationError(404, "That provider isn't linked to your account.");

    const [user] = await tx
      .select({ email: users.email, emailVerified: users.emailVerified })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const emailMethod = opts.emailSignInAvailable && Boolean(user?.email && user.emailVerified);
    if (linked.length - 1 + (emailMethod ? 1 : 0) < 1) {
      throw new MutationError(409, "Link another sign-in method before disconnecting your last one.");
    }

    if (target.login) {
      const maintained = await tx
        .select({ name: projects.name, repoUrl: projects.repoUrl })
        .from(projects)
        .where(and(eq(projects.maintainerUserId, userId), isNotNull(projects.repoUrl)));
      const proven = maintained.find((p) => {
        const owner = repoOwnerAccount(p.repoUrl!);
        return owner?.provider === provider && owner.owner === target.login!.toLowerCase();
      });
      if (proven) {
        throw new MutationError(
          409,
          `This account verifies your ownership of ${proven.name}. Keep it linked while you maintain that project.`,
        );
      }
    }

    await tx.delete(accounts).where(and(eq(accounts.userId, userId), eq(accounts.provider, provider)));
  });
}
