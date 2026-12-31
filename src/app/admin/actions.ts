"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { toActionError, type ActionResult } from "@/app/actions";
import { paletteSearch } from "@/lib/adminQueries";
import { gatedActor, requestIp } from "@/lib/api";
import { can } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import {
  banIp,
  banUser,
  createFlags,
  moderateAiReport,
  moderateSecurityReport,
  previewIpBan,
  purgeReviews,
  removeReviews,
  requirePermission,
  resolveFlags,
  restoreReviews,
  setUserRole,
  unbanIp,
  unbanUser,
  updateSiteSettings,
} from "@/lib/services/moderation";
import { createGame, mergeGames, updateGame } from "@/lib/services/games";
import type { Actor } from "@/lib/services/mutations";
import {
  banUserSchema,
  cidrSchema,
  createGameSchema,
  mergeGamesSchema,
  updateGameSchema,
  flagSchema,
  ipBanSchema,
  ipUnbanSchema,
  moderateAiReportSchema,
  moderateSecurityReportSchema,
  purgeReviewSchema,
  removeReviewSchema,
  resolveFlagSchema,
  restoreReviewSchema,
  setRoleSchema,
  unbanUserSchema,
  updateSiteSettingsSchema,
} from "@/lib/validation/schemas";

async function staff(): Promise<Actor> {
  const actor = await gatedActor(await requestIp());
  requirePermission(actor, "admin.access");
  return actor;
}

async function adminRun(fn: (actor: Actor) => Promise<string>, opts: { publicPages?: boolean } = {}): Promise<ActionResult> {
  try {
    const message = await fn(await staff());
    revalidatePath("/admin", "layout");
    if (opts.publicPages) {
      revalidatePath("/p/[slug]", "page");
      revalidatePath("/");
    }
    return { ok: true, message };
  } catch (err) {
    return toActionError(err);
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export async function removeReviewsAction(raw: unknown) {
  return adminRun(async (actor) => {
    const n = await removeReviews(db(), actor, removeReviewSchema.parse(raw));
    return `Removed ${plural(n, "review")}. Scores will refresh shortly.`;
  }, { publicPages: true });
}

export async function restoreReviewsAction(raw: unknown) {
  return adminRun(async (actor) => {
    const n = await restoreReviews(db(), actor, restoreReviewSchema.parse(raw));
    return `Restored ${plural(n, "review")}.`;
  }, { publicPages: true });
}

export async function purgeReviewsAction(raw: unknown) {
  return adminRun(async (actor) => {
    const { reviewIds } = purgeReviewSchema.parse(raw);
    const n = await purgeReviews(db(), actor, { reviewIds });
    return `Permanently deleted ${plural(n, "review")}.`;
  }, { publicPages: true });
}

export async function flagAction(raw: unknown) {
  return adminRun(async (actor) => {
    const n = await createFlags(db(), actor, flagSchema.parse(raw));
    return `Flagged ${plural(n, "item")} for review.`;
  });
}

export async function resolveFlagsAction(raw: unknown) {
  return adminRun(async (actor) => {
    const input = resolveFlagSchema.parse(raw);
    const n = await resolveFlags(db(), actor, input);
    return `${input.status === "resolved" ? "Resolved" : "Dismissed"} ${plural(n, "flag")}.`;
  });
}

export async function moderateReportAction(raw: unknown) {
  return adminRun(async (actor) => {
    await moderateSecurityReport(db(), actor, moderateSecurityReportSchema.parse(raw));
    return "Report updated. Scores will refresh in a few seconds.";
  }, { publicPages: true });
}

export async function moderateAiReportAction(raw: unknown) {
  return adminRun(async (actor) => {
    const input = moderateAiReportSchema.parse(raw);
    await moderateAiReport(db(), actor, input);
    return input.status === "confirmed" ? "Report confirmed. The AI-Assisted tag is now shown." : "Report rejected.";
  }, { publicPages: true });
}

export async function banUserAction(raw: unknown) {
  return adminRun(async (actor) => {
    const { removedReviews } = await banUser(db(), actor, banUserSchema.parse(raw));
    return `User banned and signed out${removedReviews ? `; removed ${plural(removedReviews, "review")}` : ""}.`;
  }, { publicPages: true });
}

export async function unbanUserAction(raw: unknown) {
  return adminRun(async (actor) => {
    await unbanUser(db(), actor, unbanUserSchema.parse(raw));
    return "Ban lifted.";
  });
}

export async function setRoleAction(raw: unknown) {
  return adminRun(async (actor) => {
    const role = await setUserRole(db(), actor, setRoleSchema.parse(raw));
    return `Role set to ${role}.`;
  });
}

export async function banIpAction(raw: unknown) {
  return adminRun(async (actor) => {
    const ban = await banIp(db(), actor, ipBanSchema.parse(raw));
    return `Banned ${ban.cidr}.`;
  });
}

export async function unbanIpAction(raw: unknown) {
  return adminRun(async (actor) => {
    const ban = await unbanIp(db(), actor, ipUnbanSchema.parse(raw));
    return `Lifted the ban on ${ban.cidr}.`;
  });
}

export async function updateSettingsAction(raw: unknown) {
  return adminRun(async (actor) => {
    await updateSiteSettings(db(), actor, updateSiteSettingsSchema.parse(raw));
    return "Settings saved.";
  }, { publicPages: true });
}

export async function createGameAction(raw: unknown) {
  return adminRun(async (actor) => {
    const game = await createGame(db(), actor, createGameSchema.parse(raw));
    return `Added ${game.title}.`;
  });
}

export async function updateGameAction(raw: unknown) {
  return adminRun(async (actor) => {
    const game = await updateGame(db(), actor, updateGameSchema.parse(raw));
    return `Saved ${game.title}.`;
  }, { publicPages: true });
}

export async function mergeGamesAction(raw: unknown) {
  return adminRun(async (actor) => {
    const { moved, target } = await mergeGames(db(), actor, mergeGamesSchema.parse(raw));
    return `Merged into ${target.title}; moved ${plural(moved, "project")}.`;
  }, { publicPages: true });
}

export type IpBanPreview =
  | { ok: true; cidr: string; users: { id: string; username: string; role: string }[]; more: boolean; includesYou: boolean }
  | { ok: false; error: string };

export async function previewIpBanAction(rawCidr: unknown): Promise<IpBanPreview> {
  try {
    const actor = await staff();
    const cidr = cidrSchema.parse(rawCidr);
    return { ok: true, cidr, ...(await previewIpBan(db(), actor, cidr)) };
  } catch (err) {
    const res = await toActionError(err);
    return { ok: false, error: res.ok ? "Unexpected." : res.error };
  }
}

export type PaletteResults = Awaited<ReturnType<typeof paletteSearch>>;

export async function paletteSearchAction(rawQ: unknown): Promise<PaletteResults> {
  const q = z.string().trim().min(1).max(100).safeParse(rawQ);
  if (!q.success) return { users: [], projects: [] };
  try {
    const actor = await staff();
    if (!can(actor, "admin.access")) return { users: [], projects: [] };
    return await paletteSearch(q.data);
  } catch {
    return { users: [], projects: [] };
  }
}
