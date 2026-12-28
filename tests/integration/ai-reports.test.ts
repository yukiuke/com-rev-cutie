import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { aiReports, games, moderationActions, projects, users, type UserRole, type VerificationTier } from "@db/schema";
import { db, sql } from "@/lib/db";
import { redis } from "@/lib/redis";
import { moderateAiReport } from "@/lib/services/moderation";
import {
  createProject,
  loadActor,
  MutationError,
  submitAiReport,
  type Actor,
  type MutationHooks,
} from "@/lib/services/mutations";
import { getProjectDetail } from "@/lib/queries";

const run = randomBytes(3).toString("hex");
const hooks: MutationHooks = {
  skipRateLimit: true,
  onProjectChanged: async () => {},
};

const userIds: string[] = [];
let gameId: string;

const NOTE = "The README and commit history show generated code throughout.";

async function makeUser(name: string, role: UserRole = "user", tier: VerificationTier = "tier_1_community") {
  const [u] = await db()
    .insert(users)
    .values({
      username: `${name}_${run}`.slice(0, 32),
      tier,
      role,
      oauthAccountCreatedAt: new Date(Date.now() - 400 * 86_400_000),
    })
    .returning();
  userIds.push(u!.id);
  return (await loadActor(db(), u!.id))!;
}

const expectMutationError = async (p: Promise<unknown>, status: number) => {
  await expect(p).rejects.toBeInstanceOf(MutationError);
  await p.catch((e: MutationError) => expect(e.status).toBe(status));
};

const projectInput = (slug: string, aiAssistedTag: boolean) => ({
  gameId,
  slug,
  name: `AI ${slug}`,
  summary: "Project used by AI-assisted report tests.",
  type: "mod" as const,
  isOpenSource: true,
  isAssetFree: true,
  aiAssistedTag,
});

let maintainer: Actor;
let community: Actor;
let other: Actor;
let unverified: Actor;
let mod: Actor;
let modReporter: Actor;
let maintainingMod: Actor;

let untaggedId: string;
let untaggedSlug: string;
let taggedId: string;
let rejectId: string;
let ownReportProjectId: string;
let maintainerModProjectId: string;

beforeAll(async () => {
  maintainer = await makeUser("airmaint");
  community = await makeUser("aircomm");
  other = await makeUser("airother");
  unverified = await makeUser("airnew", "user", "tier_0_unverified");
  mod = await makeUser("airmod", "moderator");
  modReporter = await makeUser("airmodr", "moderator");
  maintainingMod = await makeUser("airmmod", "moderator");

  const [g] = await db()
    .insert(games)
    .values({ slug: `it-ai-game-${run}`, title: `AI Fighter ${run}`, originalPlatform: "Arcade" })
    .returning();
  gameId = g!.id;

  untaggedSlug = `it-ai-open-${run}`;
  const untagged = await createProject(db(), maintainer, projectInput(untaggedSlug, false), hooks);
  untaggedId = untagged.id;
  expect(untagged.aiAssistedTag).toBe(false);
  expect(untagged.aiAssistedSource).toBeNull();

  const tagged = await createProject(db(), maintainer, projectInput(`it-ai-yes-${run}`, true), hooks);
  taggedId = tagged.id;
  expect(tagged.aiAssistedTag).toBe(true);
  expect(tagged.aiAssistedSource).toBe("disclosed");

  rejectId = (await createProject(db(), maintainer, projectInput(`it-ai-rej-${run}`, false), hooks)).id;
  ownReportProjectId = (await createProject(db(), maintainer, projectInput(`it-ai-own-${run}`, false), hooks)).id;
  maintainerModProjectId = (
    await createProject(db(), maintainingMod, projectInput(`it-ai-mm-${run}`, false), hooks)
  ).id;
  await db()
    .update(projects)
    .set({ maintainerUserId: maintainer.id })
    .where(inArray(projects.id, [untaggedId, taggedId, rejectId, ownReportProjectId]));
  await db()
    .update(projects)
    .set({ maintainerUserId: maintainingMod.id })
    .where(eq(projects.id, maintainerModProjectId));
});

afterAll(async () => {
  if (userIds.length) {
    await db().delete(moderationActions).where(inArray(moderationActions.actorId, userIds));
    await db().delete(aiReports).where(inArray(aiReports.reporterId, userIds));
  }
  await db().delete(games).where(eq(games.id, gameId));
  if (userIds.length) await db().delete(users).where(inArray(users.id, userIds));
  await sql().end();
  redis().disconnect();
});

describe("AI-assisted reports", () => {
  it("lets a community user report an untagged project, and keeps the report private", async () => {
    const report = await submitAiReport(db(), community, { projectId: untaggedId, note: NOTE }, hooks);
    expect(report.status).toBe("pending");
    expect(report.projectId).toBe(untaggedId);
    expect(report.reporterId).toBe(community.id);

    const detail = await getProjectDetail(untaggedSlug);
    expect(detail).not.toBeNull();
    expect(JSON.stringify(detail)).not.toContain(NOTE);
    expect(detail!.project.aiAssisted).toBe(false);
  });

  it("rejects a second pending report from the same user", async () => {
    await expectMutationError(submitAiReport(db(), community, { projectId: untaggedId, note: NOTE }, hooks), 409);
  });

  it("forbids the maintainer from reporting their own project", async () => {
    await expectMutationError(submitAiReport(db(), maintainer, { projectId: untaggedId, note: NOTE }, hooks), 403);
  });

  it("forbids unverified users from filing a report", async () => {
    await expectMutationError(submitAiReport(db(), unverified, { projectId: untaggedId, note: NOTE }, hooks), 403);
  });

  it("returns 409 when the project is already tagged", async () => {
    await expectMutationError(submitAiReport(db(), community, { projectId: taggedId, note: NOTE }, hooks), 409);
    const [row] = await db().select().from(projects).where(eq(projects.id, taggedId));
    expect(row!.aiAssistedTag).toBe(true);
    expect(row!.aiAssistedSource).toBe("disclosed");
  });

  it("lets a moderator confirm a report, tagging the project as staff_confirmed and writing an audit row", async () => {
    const [pending] = await db()
      .select()
      .from(aiReports)
      .where(and(eq(aiReports.projectId, untaggedId), eq(aiReports.reporterId, community.id)));
    const confirmed = await moderateAiReport(db(), mod, { reportId: pending!.id, status: "confirmed" });
    expect(confirmed.status).toBe("confirmed");

    const [project] = await db().select().from(projects).where(eq(projects.id, untaggedId));
    expect(project!.aiAssistedTag).toBe(true);
    expect(project!.aiAssistedSource).toBe("staff_confirmed");

    const audits = await db()
      .select()
      .from(moderationActions)
      .where(and(eq(moderationActions.actorId, mod.id), eq(moderationActions.targetId, pending!.id)));
    expect(audits.length).toBeGreaterThanOrEqual(1);
    expect(audits[0]!.action).toMatch(/ai/);
  });

  it("leaves the tag off when a moderator rejects a report", async () => {
    const report = await submitAiReport(db(), other, { projectId: rejectId, note: NOTE }, hooks);
    await moderateAiReport(db(), mod, { reportId: report.id, status: "rejected", note: "Not enough evidence." });
    const [project] = await db().select().from(projects).where(eq(projects.id, rejectId));
    expect(project!.aiAssistedTag).toBe(false);
    expect(project!.aiAssistedSource).toBeNull();
    const [row] = await db().select().from(aiReports).where(eq(aiReports.id, report.id));
    expect(row!.status).toBe("rejected");
  });

  it("stops a moderator from confirming their own report", async () => {
    const report = await submitAiReport(db(), modReporter, { projectId: ownReportProjectId, note: NOTE }, hooks);
    await expectMutationError(moderateAiReport(db(), modReporter, { reportId: report.id, status: "confirmed" }), 403);
    const [project] = await db().select().from(projects).where(eq(projects.id, ownReportProjectId));
    expect(project!.aiAssistedTag).toBe(false);
  });

  it("stops a moderator from moderating a report on a project they maintain", async () => {
    const report = await submitAiReport(db(), community, { projectId: maintainerModProjectId, note: NOTE }, hooks);
    await expectMutationError(
      moderateAiReport(db(), maintainingMod, { reportId: report.id, status: "confirmed" }),
      403,
    );
  });

  it("does not let this flow clear or rewrite a disclosed tag", async () => {
    const [row] = await db().select().from(projects).where(eq(projects.id, taggedId));
    expect(row!.aiAssistedTag).toBe(true);
    expect(row!.aiAssistedSource).toBe("disclosed");

    await expectMutationError(submitAiReport(db(), other, { projectId: taggedId, note: NOTE }, hooks), 409);

    const [after] = await db().select().from(projects).where(eq(projects.id, taggedId));
    expect(after!.aiAssistedTag).toBe(true);
    expect(after!.aiAssistedSource).toBe("disclosed");
  });

  it("refuses moderation from a regular user", async () => {
    const [pending] = await db()
      .select()
      .from(aiReports)
      .where(and(eq(aiReports.projectId, ownReportProjectId), eq(aiReports.status, "pending")));
    await expectMutationError(moderateAiReport(db(), community, { reportId: pending!.id, status: "confirmed" }), 403);
  });
});
