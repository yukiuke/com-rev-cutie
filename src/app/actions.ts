"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auth, configuredProviders, signIn, signOut } from "@/auth";
import { gatedActor, requestIp } from "@/lib/api";
import { db } from "@/lib/db";
import { LINKABLE_PROVIDERS, unlinkAccount } from "@/lib/services/accounts";
import { linkForkParent, MutationError, submitReview, submitSecurityReport, type Actor } from "@/lib/services/mutations";
import { createReviewSchema, createSecurityReportSchema, linkForkParentSchema } from "@/lib/validation/schemas";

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

export async function submitSecurityReportAction(slug: string, raw: unknown): Promise<ActionResult> {
  return run(slugArg.parse(slug), async (actor) => {
    const input = createSecurityReportSchema.parse(raw);
    await submitSecurityReport(db(), actor, input);
    return "Report filed for verification.";
  });
}

export async function linkForkParentAction(slug: string, raw: unknown): Promise<ActionResult> {
  return run(slugArg.parse(slug), async (actor) => {
    const input = linkForkParentSchema.parse(raw);
    await linkForkParent(db(), actor, input);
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
