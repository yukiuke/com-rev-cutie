"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auth, configuredProviders, signIn, signOut } from "@/auth";
import { gatedActor, requestIp } from "@/lib/api";
import { db } from "@/lib/db";
import { LINKABLE_PROVIDERS, unlinkAccount } from "@/lib/services/accounts";
import { eq } from "drizzle-orm";
import { projectReleases, projects } from "@db/schema";
import { fetchRepoPreview, type RepoReleaseAsset } from "@/lib/forge";
import { rateLimit } from "@/lib/rateLimit";
import { parseRepoUrl } from "@/lib/repoUrl";
import {
  claimProject,
  linkForkParent,
  MutationError,
  publishProjectRelease,
  setReviewHelpful,
  submitAiReport,
  submitReview,
  submitSecurityReport,
  updateReview,
  withdrawReview,
  type Actor,
} from "@/lib/services/mutations";
import {
  claimProjectSchema,
  createReleaseSchema,
  createReviewSchema,
  createSecurityReportSchema,
  linkForkParentSchema,
  submitAiReportSchema,
  updateReviewSchema,
  voteReviewSchema,
  withdrawReviewSchema,
} from "@/lib/validation/schemas";

export type ActionResult = { ok: true; message: string } | { ok: false; error: string };

export async function toActionError(err: unknown): Promise<ActionResult> {
  if (err instanceof MutationError) return { ok: false, error: err.message };
  if (err instanceof z.ZodError) {
    return { ok: false, error: err.issues.map((i) => i.message).join("; ") };
  }
  console.error("[action] unexpected error", err);
  return { ok: false, error: "Something went wrong." };
}

async function run(slug: string, fn: (actor: Actor) => Promise<string>): Promise<ActionResult> {
  try {
    const actor = await gatedActor(await requestIp());
    const message = await fn(actor);
    revalidatePath(`/p/${slug}`);
    return { ok: true, message };
  } catch (err) {
    return toActionError(err);
  }
}

const slugArg = z.string().regex(/^[a-z0-9-]{2,140}$/);

export async function submitReviewAction(slug: string, raw: unknown): Promise<ActionResult> {
  return run(slugArg.parse(slug), async (actor) => {
    const input = createReviewSchema.parse(raw);
    await submitReview(db(), actor, input);
    return "Review submitted. Scores will refresh in a few seconds.";
  });
}

export async function updateReviewAction(slug: string, raw: unknown): Promise<ActionResult> {
  return run(slugArg.parse(slug), async (actor) => {
    const input = updateReviewSchema.parse(raw);
    await updateReview(db(), actor, input);
    return "Review updated. Scores will refresh in a few seconds.";
  });
}

export async function withdrawReviewAction(slug: string, raw: unknown): Promise<ActionResult> {
  return run(slugArg.parse(slug), async (actor) => {
    const input = withdrawReviewSchema.parse(raw);
    await withdrawReview(db(), actor, input);
    return "Review withdrawn. You cannot post another review on that release.";
  });
}

export async function submitSecurityReportAction(slug: string, raw: unknown): Promise<ActionResult> {
  return run(slugArg.parse(slug), async (actor) => {
    const input = createSecurityReportSchema.parse(raw);
    await submitSecurityReport(db(), actor, input);
    return "Report filed for verification.";
  });
}

export async function submitAiReportAction(slug: string, raw: unknown): Promise<ActionResult> {
  return run(slugArg.parse(slug), async (actor) => {
    const input = submitAiReportSchema.parse(raw);
    await submitAiReport(db(), actor, input);
    return "Report filed for staff review.";
  });
}

export async function linkForkParentAction(slug: string, raw: unknown): Promise<ActionResult> {
  return run(slugArg.parse(slug), async (actor) => {
    const input = linkForkParentSchema.parse(raw);
    await linkForkParent(db(), actor, input);
    return "Fork parent linked.";
  });
}

export async function setReviewHelpfulAction(slug: string, raw: unknown): Promise<ActionResult> {
  return run(slugArg.parse(slug), async (actor) => {
    const input = voteReviewSchema.parse(raw);
    await setReviewHelpful(db(), actor, input);
    return input.helpful ? "Marked helpful." : "Vote removed.";
  });
}

export async function claimProjectAction(slug: string, projectId: string): Promise<ActionResult> {
  return run(slugArg.parse(slug), async (actor) => {
    const input = claimProjectSchema.parse({ projectId });
    await claimProject(db(), actor, input.projectId);
    return "You're now the verified maintainer of this project.";
  });
}

export interface ReleaseOption {
  tag: string;
  publishedAt: string | null;
  assets: RepoReleaseAsset[];
}

/** Repo releases not yet indexed, for the maintainer's publish form. */
export async function releaseOptionsAction(
  projectId: string,
): Promise<{ ok: true; options: ReleaseOption[] } | { ok: false; error: string }> {
  try {
    const actor = await gatedActor(await requestIp(), { allowReadOnly: true });
    const id = z.uuid().parse(projectId);
    const [project] = await db()
      .select({ repoUrl: projects.repoUrl, maintainerUserId: projects.maintainerUserId })
      .from(projects)
      .where(eq(projects.id, id))
      .limit(1);
    if (!project) throw new MutationError(404, "Project not found.");
    if (project.maintainerUserId !== actor.id) throw new MutationError(403, "Only the maintainer can publish releases.");
    const ref = project.repoUrl ? parseRepoUrl(project.repoUrl) : null;
    if (!ref) return { ok: true, options: [] };

    const rl = await rateLimit("repoPreview", actor.id);
    if (!rl.allowed) throw new MutationError(429, "Too many lookups. Try again shortly.");
    const preview = await fetchRepoPreview(ref).catch(() => {
      throw new MutationError(400, `Couldn't reach ${ref.host} right now. Enter the tag by hand.`);
    });
    const known = new Set(
      (
        await db()
          .select({ tag: projectReleases.versionTag })
          .from(projectReleases)
          .where(eq(projectReleases.projectId, id))
      ).map((r) => r.tag),
    );
    const options = (preview?.releases ?? []).filter(
      (r) => !known.has(r.tag) && createReleaseSchema.shape.versionTag.safeParse(r.tag).success,
    );
    return { ok: true, options };
  } catch (err) {
    return toActionError(err) as Promise<{ ok: false; error: string }>;
  }
}

export async function publishReleaseAction(slug: string, raw: unknown): Promise<ActionResult> {
  return run(slugArg.parse(slug), async (actor) => {
    const input = createReleaseSchema.parse(raw);
    const release = await publishProjectRelease(db(), actor, input);
    return `Published ${release.versionTag}.${release.sha256Hash ? " The hash will be checked on VirusTotal shortly." : ""}`;
  });
}

const redirectArg = z.enum(["/", "/settings/accounts"]).catch("/");

export async function signInAction(formData: FormData) {
  const provider = z.enum(["github", "gitlab", "discord", "nodemailer"]).parse(formData.get("provider"));
  const email = formData.get("email");
  await signIn(provider, {
    redirectTo: redirectArg.parse(formData.get("redirectTo") ?? undefined),
    ...(provider === "nodemailer" ? { email: z.email().parse(email) } : {}),
  });
}

export async function unlinkAccountAction(provider: string): Promise<ActionResult> {
  try {
    const session = await auth();
    if (!session?.user?.id) return { ok: false, error: "Sign in required." };
    const parsed = z.enum(LINKABLE_PROVIDERS).parse(provider);
    const emailSignInAvailable = configuredProviders().some((p) => p.id === "nodemailer");
    await unlinkAccount(db(), session.user.id, parsed, { emailSignInAvailable });
    revalidatePath("/settings/accounts");
    return { ok: true, message: "Disconnected." };
  } catch (err) {
    if (err instanceof MutationError) return { ok: false, error: err.message };
    if (err instanceof z.ZodError) return { ok: false, error: "Unknown provider." };
    console.error("[action] unlink failed", err);
    return { ok: false, error: "Something went wrong." };
  }
}

export async function signOutAction() {
  await signOut({ redirectTo: "/" });
}
