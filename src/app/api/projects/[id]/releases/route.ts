import { NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, readJson, requireActor } from "@/lib/api";
import { db } from "@/lib/db";
import { publishProjectRelease } from "@/lib/services/mutations";
import { createReleaseSchema } from "@/lib/validation/schemas";

export const dynamic = "force-dynamic";

const bodySchema = createReleaseSchema.omit({ projectId: true });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const projectId = z.uuid().parse((await params).id);
    const actor = await requireActor(req);
    const input = await readJson(req, bodySchema);
    const release = await publishProjectRelease(db(), actor, { ...input, projectId });
    return NextResponse.json({ release }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
