import { NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, readJson, requireActor } from "@/lib/api";
import { db } from "@/lib/db";
import { linkForkParent } from "@/lib/services/mutations";

export const dynamic = "force-dynamic";

const bodySchema = z.strictObject({ parentProjectId: z.uuid() });

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const projectId = z.uuid().parse((await params).id);
    const actor = await requireActor(req);
    const { parentProjectId } = await readJson(req, bodySchema);
    const project = await linkForkParent(db(), actor, { projectId, parentProjectId });
    return NextResponse.json({ project });
  } catch (err) {
    return handleRouteError(err);
  }
}
