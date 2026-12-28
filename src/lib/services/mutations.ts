import { and, eq, gt, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import {
  accounts,
  aiReports,
  games,
  projectReleases,
  projects,
  projectScoreSummaries,
  reviewHelpfulVotes,
  reviews,
  securityReports,
  userBans,
  users,
  type UserRole,
  type VerificationTier,
} from "@db/schema";
import type { Database, Tx } from "@/lib/db";
import { atLeast, maxTier } from "@/lib/auth/tiering";
import { enqueueRecalculate, enqueueTelemetrySync } from "@/lib/queue/client";
import { rateLimit, type RateLimitAction } from "@/lib/rateLimit";
import { canonicalizeRepoUrl, parseRepoUrl, repoUrlKey } from "@/lib/repoUrl";
import { accountAgeDays, toStoredWeight, userTrustWeight } from "@/lib/scoring/weights";
import type {
  CreateProjectInput,
  CreateReleaseInput,
  CreateReviewInput,
  CreateSecurityReportInput,
  SubmitAiReportInput,
  UpdateReviewInput,
  VoteReviewInput,
  WithdrawReviewInput,
} from "@/lib/validation/schemas";
import { getSiteSettings } from "@/lib/settings";
import { recordIpEvent } from "./access";
import { publishRelease } from "./releases";

export class MutationError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 429,
    message: string,
  ) {
    super(message);
  }
}

export type ForgeProvider = "github" | "gitlab";
export const FORGE_PROVIDERS: readonly ForgeProvider[] = ["github", "gitlab"];

export interface ActiveBan {
  id: string;
  reason: string;
  expiresAt: Date | null;
}

export interface Actor {
  id: string;
  username: string;
  tier: VerificationTier;
  role: UserRole;
  activeBan: ActiveBan | null;
  /** Trusted client IP of the current request, when known. */
  ip?: string | null;
  oauthProvider: string | null;
  accountCreatedAt: Date;
  /** Logins of linked forge accounts, the only basis for repo ownership. */
  forgeLogins: Partial<Record<ForgeProvider, string>>;
}

export async function loadForgeLogins(db: Database, userId: string): Promise<Actor["forgeLogins"]> {
  const rows = await db
    .select({ provider: accounts.provider, login: accounts.login })
    .from(accounts)
    .where(
      and(eq(accounts.userId, userId), inArray(accounts.provider, [...FORGE_PROVIDERS]), isNotNull(accounts.login)),
    );
  const logins: Actor["forgeLogins"] = {};
  for (const r of rows) logins[r.provider as ForgeProvider] = r.login!;
  return logins;
}

export const activeBanWhere = () =>
  and(isNull(userBans.revokedAt), or(isNull(userBans.expiresAt), gt(userBans.expiresAt, sql`now()`)));

export async function loadActiveBan(db: Database, userId: string): Promise<ActiveBan | null> {
  const [ban] = await db
    .select({ id: userBans.id, reason: userBans.reason, expiresAt: userBans.expiresAt })
    .from(userBans)
    .where(and(eq(userBans.userId, userId), activeBanWhere()))
    .orderBy(sql`${userBans.expiresAt} DESC NULLS FIRST`)
    .limit(1);
  return ban ?? null;
}

export async function loadActor(db: Database, userId: string): Promise<Actor | null> {
  const [u] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    tier: u.tier,
    role: u.role,
    activeBan: await loadActiveBan(db, u.id),
    oauthProvider: u.oauthProvider,
    accountCreatedAt: u.oauthAccountCreatedAt ?? u.createdAt,
    forgeLogins: await loadForgeLogins(db, u.id),
  };
}

export interface MutationHooks {
  /** Defaults to BullMQ; tests may override. */
  onProjectChanged?: (projectId: string) => Promise<void>;
  skipRateLimit?: boolean;
}

export function assertNotBanned(actor: Pick<Actor, "activeBan">) {
  const ban = actor.activeBan;
  if (!ban) return;
  const until = ban.expiresAt ? `until ${ban.expiresAt.toISOString().slice(0, 10)}` : "permanently";
  throw new MutationError(403, `Your account is suspended ${until}: ${ban.reason}`);
}

async function guard(actor: Actor, action: RateLimitAction, hooks: MutationHooks) {
  assertNotBanned(actor);
  if (hooks.skipRateLimit) return;
  const rl = await rateLimit(action, actor.id);
  if (!rl.allowed) {
    throw new MutationError(429, `Rate limit exceeded. Retry in ${Math.ceil(rl.retryAfterMs / 1000)}s.`);
  }
}

function requireTier(actor: Actor, min: VerificationTier, what: string) {
  if (!atLeast(actor.tier, min)) {
    throw new MutationError(403, `${what} requires ${min.replace(/_/g, " ")} or higher.`);
  }
}

function pgCode(err: unknown): string | undefined {
  let e: unknown = err;
  for (let i = 0; i < 3 && e && typeof e === "object"; i++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string") return code;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
}

const changed = (hooks: MutationHooks, projectId: string) =>
  (hooks.onProjectChanged ?? enqueueRecalculate)(projectId);

const PROVIDER_FOR_HOST: Record<string, ForgeProvider | undefined> = {
  "github.com": "github",
  "gitlab.com": "gitlab",
};

/** Forge account (provider + login) that proves ownership of `repoUrl`, if any. */
export function repoOwnerAccount(repoUrl: string): { provider: ForgeProvider; owner: string } | null {
  const ref = parseRepoUrl(repoUrl);
  const provider = ref ? PROVIDER_FOR_HOST[ref.host] : undefined;
  return ref && provider ? { provider, owner: ref.owner.split("/")[0]!.toLowerCase() } : null;
}

/** Maintainer ownership: a linked account on the repo's forge has the repo owner's login. */
export function actorOwnsRepo(actor: Pick<Actor, "forgeLogins">, repoUrl: string): boolean {
  const owner = repoOwnerAccount(repoUrl);
  const login = owner ? actor.forgeLogins[owner.provider] : undefined;
  return !!login && login.toLowerCase() === owner!.owner;
}

/** Project already listed under the same canonical repo URL (case-insensitive). */
export async function findProjectByRepoUrl(db: Database, repoUrl: string) {
  const canonical = canonicalizeRepoUrl(repoUrl);
  if (!canonical) return null;
  const [row] = await db
    .select({ id: projects.id, slug: projects.slug, name: projects.name })
    .from(projects)
    .where(sql`lower(${projects.repoUrl}) = ${repoUrlKey(canonical)}`)
    .limit(1);
  return row ?? null;
}

export type NewProjectInput = Omit<CreateProjectInput, "gameId">;

export interface CreateProjectOptions extends MutationHooks {
  /** Resolves the game inside the project transaction (used by the submission form). */
  resolveGameId?: (tx: Tx) => Promise<string>;
}

export async function createProject(
  db: Database,
  actor: Actor,
  input: CreateProjectInput,
  hooks?: MutationHooks,
): Promise<typeof projects.$inferSelect>;
export async function createProject(
  db: Database,
  actor: Actor,
  input: NewProjectInput,
  hooks: CreateProjectOptions & { resolveGameId: (tx: Tx) => Promise<string> },
): Promise<typeof projects.$inferSelect>;
export async function createProject(
  db: Database,
  actor: Actor,
  input: NewProjectInput & { gameId?: string },
  hooks: CreateProjectOptions = {},
) {
  requireTier(actor, "tier_1_community", "Submitting a project");
  await guard(actor, "createProject", hooks);

  let repoUrl: string | null = null;
  if (input.repoUrl) {
    repoUrl = canonicalizeRepoUrl(input.repoUrl);
    if (!repoUrl) throw new MutationError(400, "That repository URL isn't supported.");
  }
  const ownsRepo = repoUrl ? actorOwnsRepo(actor, repoUrl) : false;

  const project = await db.transaction(async (tx) => {
    const gameId = hooks.resolveGameId ? await hooks.resolveGameId(tx) : input.gameId;
    if (!gameId) throw new MutationError(400, "Pick a game.");
    const [game] = await tx.select({ id: games.id }).from(games).where(eq(games.id, gameId)).limit(1);
    if (!game) throw new MutationError(404, "Game not found.");

    if (repoUrl) {
      const [dupe] = await tx
        .select({ slug: projects.slug })
        .from(projects)
        .where(sql`lower(${projects.repoUrl}) = ${repoUrlKey(repoUrl)}`)
        .limit(1);
      if (dupe) throw new MutationError(409, `This repository is already listed as /p/${dupe.slug}.`);
    }
    if (input.parentProjectId) {
      const [parent] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.id, input.parentProjectId))
        .limit(1);
      if (!parent) throw new MutationError(404, "Parent project not found.");
    }
    const [existing] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.slug, input.slug))
      .limit(1);
    if (existing) throw new MutationError(409, "A project with this slug already exists.");

    const [row] = await tx
      .insert(projects)
      .values({
        ...input,
        gameId,
        repoUrl,
        gameVersion: input.gameVersion || null,
        maintainerUserId: ownsRepo ? actor.id : null,
        aiAssistedSource: input.aiAssistedTag ? "disclosed" : null,
      })
      .returning()
      .catch((err: unknown) => {
        if (pgCode(err) === "23505") throw new MutationError(409, "That slug or repository is already listed.");
        throw err;
      });
    await tx.insert(projectScoreSummaries).values({ projectId: row!.id }).onConflictDoNothing();
    if (ownsRepo) {
      await tx
        .update(users)
        .set({ tier: maxTier(actor.tier, "tier_3_maintainer") })
        .where(eq(users.id, actor.id));
    }
    return row!;
  });

  await recordIpEvent(db, actor.id, actor.ip, "project");
  if (project.repoUrl && !hooks.onProjectChanged) await enqueueTelemetrySync(project.id);
  await changed(hooks, project.id);
  return project;
}

export async function claimProject(db: Database, actor: Actor, projectId: string, hooks: MutationHooks = {}) {
  await guard(actor, "claimProject", hooks);
  const project = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(projects).where(eq(projects.id, projectId)).for("update").limit(1);
    if (!row) throw new MutationError(404, "Project not found.");
    if (row.maintainerUserId) throw new MutationError(409, "This project already has a maintainer.");
    if (!row.repoUrl || !actorOwnsRepo(actor, row.repoUrl)) {
      throw new MutationError(403, "Link the GitHub or GitLab account that owns this repository to claim it.");
    }
    const [updated] = await tx
      .update(projects)
      .set({ maintainerUserId: actor.id })
      .where(and(eq(projects.id, projectId), isNull(projects.maintainerUserId)))
      .returning();
    if (!updated) throw new MutationError(409, "This project already has a maintainer.");
    await tx.update(users).set({ tier: maxTier(actor.tier, "tier_3_maintainer") }).where(eq(users.id, actor.id));
    return updated;
  });
  await changed(hooks, project.id);
  return project;
}

export async function publishProjectRelease(
  db: Database,
  actor: Actor,
  input: CreateReleaseInput,
  hooks: MutationHooks = {},
) {
  const [project] = await db.select().from(projects).where(eq(projects.id, input.projectId)).limit(1);
  if (!project) throw new MutationError(404, "Project not found.");
  if (project.maintainerUserId !== actor.id) {
    throw new MutationError(403, "Only the verified maintainer can publish releases.");
  }
  await guard(actor, "publishRelease", hooks);

  const release = await publishRelease(db, input);
  if (!release) throw new MutationError(409, "That version tag already exists.");
  await recordIpEvent(db, actor.id, actor.ip, "release");
  if (release.sha256Hash && !hooks.onProjectChanged) await enqueueTelemetrySync(project.id, release.id);
  await changed(hooks, project.id);
  return release;
}

async function loadReleaseWithProject(db: Database, releaseId: string) {
  const [row] = await db
    .select({
      releaseId: projectReleases.id,
      projectId: projects.id,
      maintainerUserId: projects.maintainerUserId,
    })
    .from(projectReleases)
    .innerJoin(projects, eq(projects.id, projectReleases.projectId))
    .where(eq(projectReleases.id, releaseId))
    .limit(1);
  if (!row) throw new MutationError(404, "Release not found.");
  return row;
}

export async function submitReview(
  db: Database,
  actor: Actor,
  input: CreateReviewInput,
  hooks: MutationHooks = {},
) {
  const { minReviewTier } = await getSiteSettings(db);
  requireTier(actor, minReviewTier, "Reviewing");
  const target = await loadReleaseWithProject(db, input.releaseId);
  await guard(actor, "submitReview", hooks);

  const isMaintainer = target.maintainerUserId === actor.id;
  const baseWeight = toStoredWeight(
    userTrustWeight({
      tier: actor.tier,
      accountAgeDays: accountAgeDays(actor.accountCreatedAt),
      isProjectMaintainer: isMaintainer,
    }),
  );

  const [row] = await db
    .insert(reviews)
    .values({
      ...input,
      hardwareNotes: input.hardwareNotes || null,
      body: input.body || null,
      projectId: target.projectId,
      userId: actor.id,
      baseWeight,
    })
    .onConflictDoNothing({ target: [reviews.releaseId, reviews.userId] })
    .returning();
  if (!row) throw new MutationError(409, "You have already reviewed this release.");

  await recordIpEvent(db, actor.id, actor.ip, "review");
  await changed(hooks, target.projectId);
  return row;
}

async function loadOwnReview(db: Database, actor: Actor, reviewId: string) {
  const [review] = await db.select().from(reviews).where(eq(reviews.id, reviewId)).limit(1);
  if (!review) throw new MutationError(404, "Review not found.");
  if (review.userId !== actor.id) throw new MutationError(403, "You can only change your own review.");
  if (review.removedAt || review.withdrawnAt) {
    throw new MutationError(409, "This review can no longer be changed.");
  }
  return review;
}

export async function updateReview(
  db: Database,
  actor: Actor,
  input: UpdateReviewInput,
  hooks: MutationHooks = {},
) {
  const { minReviewTier } = await getSiteSettings(db);
  requireTier(actor, minReviewTier, "Reviewing");
  const review = await loadOwnReview(db, actor, input.reviewId);
  await guard(actor, "submitReview", hooks);

  const [row] = await db
    .update(reviews)
    .set({
      os: input.os,
      arch: input.arch,
      hardwareNotes: input.hardwareNotes || null,
      performanceScore: input.performanceScore,
      originalityScore: input.originalityScore,
      completenessScore: input.completenessScore,
      setupEaseScore: input.setupEaseScore,
      tags: input.tags,
      body: input.body || null,
    })
    .where(and(eq(reviews.id, review.id), isNull(reviews.withdrawnAt), isNull(reviews.removedAt)))
    .returning();
  if (!row) throw new MutationError(409, "This review can no longer be changed.");

  await changed(hooks, review.projectId);
  return row;
}

export async function withdrawReview(
  db: Database,
  actor: Actor,
  input: WithdrawReviewInput,
  hooks: MutationHooks = {},
) {
  const review = await loadOwnReview(db, actor, input.reviewId);
  await guard(actor, "withdrawReview", hooks);

  const [row] = await db
    .update(reviews)
    .set({ withdrawnAt: new Date() })
    .where(and(eq(reviews.id, review.id), isNull(reviews.withdrawnAt), isNull(reviews.removedAt)))
    .returning();
  if (!row) throw new MutationError(409, "This review can no longer be changed.");

  await changed(hooks, review.projectId);
  return row;
}

export async function setReviewHelpful(
  db: Database,
  actor: Actor,
  input: VoteReviewInput,
  hooks: MutationHooks = {},
) {
  const [review] = await db.select().from(reviews).where(eq(reviews.id, input.reviewId)).limit(1);
  if (!review || review.removedAt || review.withdrawnAt) throw new MutationError(404, "Review not found.");
  if (review.userId === actor.id) throw new MutationError(403, "You cannot vote on your own review.");
  await guard(actor, "reviewVote", hooks);

  const helpfulUpvotes = await db.transaction(async (tx) => {
    if (input.helpful) {
      await tx
        .insert(reviewHelpfulVotes)
        .values({ reviewId: review.id, userId: actor.id })
        .onConflictDoNothing();
    } else {
      await tx
        .delete(reviewHelpfulVotes)
        .where(and(eq(reviewHelpfulVotes.reviewId, review.id), eq(reviewHelpfulVotes.userId, actor.id)));
    }
    const [counted] = await tx
      .select({ n: sql<number>`count(*)::int`.mapWith(Number) })
      .from(reviewHelpfulVotes)
      .where(eq(reviewHelpfulVotes.reviewId, review.id));
    const n = counted?.n ?? 0;
    await tx.update(reviews).set({ helpfulUpvotes: n }).where(eq(reviews.id, review.id));
    return n;
  });

  await changed(hooks, review.projectId);
  return { reviewId: review.id, helpfulUpvotes };
}

export async function submitSecurityReport(
  db: Database,
  actor: Actor,
  input: CreateSecurityReportInput,
  hooks: MutationHooks = {},
) {
  requireTier(actor, "tier_1_community", "Filing a security report");
  const target = await loadReleaseWithProject(db, input.releaseId);
  if (target.maintainerUserId === actor.id) {
    throw new MutationError(403, "Maintainers cannot file security reports against their own project.");
  }
  await guard(actor, "securityReport", hooks);

  const reviewerWeight = toStoredWeight(
    userTrustWeight({
      tier: actor.tier,
      accountAgeDays: accountAgeDays(actor.accountCreatedAt),
      isProjectMaintainer: false,
      boosted: true,
    }),
  );

  const [row] = await db
    .insert(securityReports)
    .values({ ...input, projectId: target.projectId, reporterId: actor.id, reviewerWeight })
    .returning();

  await recordIpEvent(db, actor.id, actor.ip, "security_report");
  await changed(hooks, target.projectId);
  return row!;
}

export async function submitAiReport(
  db: Database,
  actor: Actor,
  input: SubmitAiReportInput,
  hooks: MutationHooks = {},
) {
  requireTier(actor, "tier_1_community", "Filing an AI-assisted report");
  const [project] = await db
    .select({
      id: projects.id,
      maintainerUserId: projects.maintainerUserId,
      aiAssistedTag: projects.aiAssistedTag,
    })
    .from(projects)
    .where(eq(projects.id, input.projectId))
    .limit(1);
  if (!project) throw new MutationError(404, "Project not found.");
  if (project.maintainerUserId === actor.id) {
    throw new MutationError(403, "Maintainers cannot file AI-assisted reports against their own project.");
  }
  if (project.aiAssistedTag) {
    throw new MutationError(409, "This project already shows the AI-Assisted tag.");
  }
  await guard(actor, "aiReport", hooks);

  const [row] = await db
    .insert(aiReports)
    .values({ projectId: project.id, reporterId: actor.id, note: input.note })
    .returning()
    .catch((err: unknown) => {
      if (pgCode(err) === "23505") throw new MutationError(409, "You already have a pending AI-assisted report on this project.");
      throw err;
    });
  return row!;
}

/** Tier 2+ may attach a parent to a project that has none, provided it does not form a cycle. */
export async function linkForkParent(
  db: Database,
  actor: Actor,
  input: { projectId: string; parentProjectId: string },
  hooks: MutationHooks = {},
) {
  requireTier(actor, "tier_2_developer", "Linking a fork parent");
  if (input.projectId === input.parentProjectId) {
    throw new MutationError(400, "A project cannot be its own parent.");
  }
  await guard(actor, "linkFork", hooks);

  const result = await db.transaction(async (tx) => {
    const [project] = await tx
      .select()
      .from(projects)
      .where(eq(projects.id, input.projectId))
      .for("update")
      .limit(1);
    if (!project) throw new MutationError(404, "Project not found.");
    if (project.parentProjectId && project.maintainerUserId !== actor.id) {
      throw new MutationError(409, "This project already has a fork parent.");
    }

    const cycle = await tx.execute<{ id: string }>(sql`
      WITH RECURSIVE ancestors AS (
        SELECT id, parent_project_id FROM projects WHERE id = ${input.parentProjectId}
        UNION
        SELECT p.id, p.parent_project_id FROM projects p
        JOIN ancestors a ON p.id = a.parent_project_id
      )
      SELECT id FROM ancestors WHERE id = ${input.projectId} LIMIT 1
    `);
    if (cycle.length > 0) throw new MutationError(400, "That link would create a lineage cycle.");

    const [parent] = await tx
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, input.parentProjectId))
      .limit(1);
    if (!parent) throw new MutationError(404, "Parent project not found.");

    const [updated] = await tx
      .update(projects)
      .set({ parentProjectId: input.parentProjectId })
      .where(and(eq(projects.id, input.projectId)))
      .returning();
    return updated!;
  });

  await changed(hooks, input.projectId);
  return result;
}
