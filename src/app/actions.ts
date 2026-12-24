"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auth, configuredProviders, signIn, signOut } from "@/auth";
import { db } from "@/lib/db";
import { LINKABLE_PROVIDERS, unlinkAccount } from "@/lib/services/accounts";
import {
  linkForkParent,
  loadActor,
  moderateSecurityReport,
  MutationError,
  submitReview,
  submitSecurityReport,
} from "@/lib/services/mutations";
import {
  createReviewSchema,
  createSecurityReportSchema,
  linkForkParentSchema,
  moderateSecurityReportSchema,
} from "@/lib/validation/schemas";

export type ActionResult = { ok: true; message: string } | { ok: false; error: string };

async function run(slug: string, fn: (actorId: string) => Promise<string>): Promise<ActionResult> {
  try {
    const session = await auth();
    if (!session?.user?.id) return { ok: false, error: "Sign in required." };
    const message = await fn(session.user.id);
    revalidatePath(`/p/${slug}`);
    return { ok: true, message };
  } catch (err) {
    if (err instanceof MutationError) return { ok: false, error: err.message };
    if (err instanceof z.ZodError) {
      return { ok: false, error: err.issues.map((i) => i.message).join("; ") };
    }
    console.error("[action] unexpected error", err);
    return { ok: false, error: "Something went wrong." };
  }
}

async function actorOrThrow(userId: string) {
  const actor = await loadActor(db(), userId);
  if (!actor) throw new MutationError(401, "Sign in required.");
  return actor;
}

const slugArg = z.string().regex(/^[a-z0-9-]{2,140}$/);

export async function submitReviewAction(slug: string, raw: unknown): Promise<ActionResult> {
  return run(slugArg.parse(slug), async (userId) => {
    const input = createReviewSchema.parse(raw);
    await submitReview(db(), await actorOrThrow(userId), input);
    return "Review submitted. Scores will refresh in a few seconds.";
  });
}

export async function submitSecurityReportAction(slug: string, raw: unknown): Promise<ActionResult> {
  return run(slugArg.parse(slug), async (userId) => {
    const input = createSecurityReportSchema.parse(raw);
    await submitSecurityReport(db(), await actorOrThrow(userId), input);
    return "Report filed for verification.";
  });
}

export async function moderateSecurityReportAction(slug: string, raw: unknown): Promise<ActionResult> {
  const result = await run(slugArg.parse(slug), async (userId) => {
    const input = moderateSecurityReportSchema.parse(raw);
    await moderateSecurityReport(db(), await actorOrThrow(userId), input);
    return "Report updated. Scores will refresh in a few seconds.";
  });
  if (result.ok) revalidatePath("/moderation");
  return result;
}

export async function linkForkParentAction(slug: string, raw: unknown): Promise<ActionResult> {
  return run(slugArg.parse(slug), async (userId) => {
    const input = linkForkParentSchema.parse(raw);
    await linkForkParent(db(), await actorOrThrow(userId), input);
    return "Fork parent linked.";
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
