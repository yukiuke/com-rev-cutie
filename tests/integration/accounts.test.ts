import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { accounts, games, projects, users } from "@db/schema";
import { db, sql } from "@/lib/db";
import { redis } from "@/lib/redis";
import { listLinkedAccounts, unlinkAccount } from "@/lib/services/accounts";
import { MutationError } from "@/lib/services/mutations";

const run = randomBytes(3).toString("hex");
const userIds: string[] = [];
let gameId: string;

async function makeUser(name: string, opts: { verifiedEmail?: boolean } = {}) {
  const [u] = await db()
    .insert(users)
    .values({
      username: `${name}_${run}`,
      email: opts.verifiedEmail ? `${name}-${run}@example.test` : null,
      emailVerified: opts.verifiedEmail ? new Date() : null,
    })
    .returning();
  userIds.push(u!.id);
  return u!.id;
}

const link = (userId: string, provider: string, login: string) =>
  db().insert(accounts).values({ userId, type: "oauth", provider, providerAccountId: `${provider}-${login}`, login });

async function expectStatus(p: Promise<unknown>, status: number, message?: RegExp) {
  const err = await p.catch((e: unknown) => e);
  expect(err).toBeInstanceOf(MutationError);
  expect((err as MutationError).status).toBe(status);
  if (message) expect((err as MutationError).message).toMatch(message);
}

const providersOf = async (userId: string) => (await listLinkedAccounts(db(), userId)).accounts.map((a) => a.provider);

beforeAll(async () => {
  const [g] = await db()
    .insert(games)
    .values({ slug: `acct-game-${run}`, title: `Account Fighter ${run}`, originalPlatform: "Arcade" })
    .returning();
  gameId = g!.id;
});

afterAll(async () => {
  await db().delete(games).where(eq(games.id, gameId));
  if (userIds.length) await db().delete(users).where(inArray(users.id, userIds));
  await sql().end();
  redis().disconnect();
});

describe("unlinking accounts", () => {
  it("refuses to remove the last sign-in method", async () => {
    const userId = await makeUser("acctlast");
    await link(userId, "steam", `last-${run}`);
    await expectStatus(unlinkAccount(db(), userId, "steam", { emailSignInAvailable: true }), 409, /last one/);
    expect(await providersOf(userId)).toEqual(["steam"]);
  });

  it("counts a verified email only when email sign-in is available", async () => {
    const userId = await makeUser("acctemail", { verifiedEmail: true });
    await link(userId, "discord", `email-${run}`);
    await expectStatus(unlinkAccount(db(), userId, "discord", { emailSignInAvailable: false }), 409);
    await unlinkAccount(db(), userId, "discord", { emailSignInAvailable: true });
    expect(await providersOf(userId)).toEqual([]);
  });

  it("refuses to drop the forge account that proves ownership of a maintained project", async () => {
    const userId = await makeUser("acctmaint");
    const login = `maint-${run}`;
    await link(userId, "github", login);
    await link(userId, "steam", login);
    await db()
      .insert(projects)
      .values({
        gameId,
        slug: `acct-proj-${run}`,
        name: `Owned Project ${run}`,
        summary: "Maintained project that pins its GitHub link.",
        type: "decomp",
        repoUrl: `https://github.com/${login}/owned`,
        maintainerUserId: userId,
        isOpenSource: true,
        isAssetFree: true,
        aiAssistedTag: false,
      });

    await expectStatus(
      unlinkAccount(db(), userId, "github", { emailSignInAvailable: true }),
      409,
      new RegExp(`Owned Project ${run}`),
    );
    await unlinkAccount(db(), userId, "steam", { emailSignInAvailable: true });
    expect(await providersOf(userId)).toEqual(["github"]);
  });

  it("unlinks a non-critical provider and 404s for providers that aren't linked", async () => {
    const userId = await makeUser("acctok");
    await link(userId, "github", `ok-${run}`);
    await link(userId, "discord", `ok-${run}`);
    await unlinkAccount(db(), userId, "github", { emailSignInAvailable: false });
    expect(await providersOf(userId)).toEqual(["discord"]);
    await expectStatus(unlinkAccount(db(), userId, "gitlab", { emailSignInAvailable: false }), 404);
  });
});
