"use server";

import { revalidatePath } from "next/cache";
import { toActionError } from "@/app/actions";
import { gatedActor, requestIp } from "@/lib/api";
import { db } from "@/lib/db";
import { fetchRepoPreview } from "@/lib/forge";
import { resolveGame, searchGames, warmGameChoice } from "@/lib/games/catalog";
import type { GameSearchResult } from "@/lib/games/types";
import { rateLimit, type RateLimitAction } from "@/lib/rateLimit";
import { parseRepoUrl } from "@/lib/repoUrl";
import { buildSubmissionPreview, isSlugTaken, type SubmissionPreview } from "@/lib/submission/preview";
import { type Actor, createProject, MutationError } from "@/lib/services/mutations";
import {
  gameSearchSchema,
  repoPreviewSchema,
  slugCheckSchema,
  submitProjectSchema,
} from "@/lib/validation/schemas";

type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

async function limited(actor: Actor, action: RateLimitAction) {
  const rl = await rateLimit(action, actor.id);
  if (!rl.allowed) {
    throw new MutationError(429, `Too many lookups. Try again in ${Math.ceil(rl.retryAfterMs / 1000)}s.`);
  }
}

/** Signed-in only, so anonymous traffic can't spend the forge and catalog API quotas. */
const reader = async () => gatedActor(await requestIp(), { allowReadOnly: true });

export async function previewRepoAction(raw: unknown): Promise<Result<{ preview: SubmissionPreview }>> {
  try {
    const actor = await reader();
    const { repoUrl } = repoPreviewSchema.parse(raw);
    await limited(actor, "repoPreview");
    return { ok: true, preview: await buildSubmissionPreview(db(), actor, repoUrl) };
  } catch (err) {
    return toActionError(err) as Promise<{ ok: false; error: string }>;
  }
}

export async function searchGamesAction(raw: unknown): Promise<Result<{ result: GameSearchResult }>> {
  try {
    const actor = await reader();
    const { q } = gameSearchSchema.parse(raw);
    await limited(actor, "gameSearch");
    return { ok: true, result: await searchGames(db(), q) };
  } catch (err) {
    return toActionError(err) as Promise<{ ok: false; error: string }>;
  }
}

export async function checkSlugAction(raw: unknown): Promise<Result<{ taken: boolean }>> {
  try {
    await reader();
    const { slug } = slugCheckSchema.parse(raw);
    return { ok: true, taken: await isSlugTaken(db(), slug) };
  } catch (err) {
    return toActionError(err) as Promise<{ ok: false; error: string }>;
  }
}

export async function submitProjectAction(raw: unknown): Promise<Result<{ slug: string; message: string }>> {
  try {
    const actor = await gatedActor(await requestIp());
    const { game, ...input } = submitProjectSchema.parse(raw);

    // Open-source status comes from our own (cached) look at the repo, never from the client.
    let isOpenSource = false;
    const ref = input.repoUrl ? parseRepoUrl(input.repoUrl) : null;
    if (ref) {
      const preview = await fetchRepoPreview(ref).catch(() => null);
      isOpenSource = preview?.isOpenSource ?? false;
    }

    await warmGameChoice(game);
    const project = await createProject(
      db(),
      actor,
      { ...input, isOpenSource },
      { resolveGameId: (tx) => resolveGame(tx, game) },
    );
    revalidatePath("/");
    return {
      ok: true,
      slug: project.slug,
      message: project.maintainerUserId
        ? "Project submitted. You're its verified maintainer."
        : "Project submitted.",
    };
  } catch (err) {
    return toActionError(err) as Promise<{ ok: false; error: string }>;
  }
}
