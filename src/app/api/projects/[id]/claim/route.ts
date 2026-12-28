import { NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, requireActor } from "@/lib/api";
import { db } from "@/lib/db";
import { claimProject } from "@/lib/services/mutations";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const projectId = z.uuid().parse((await params).id);
    const actor = await requireActor(req);
    const project = await claimProject(db(), actor, projectId);
    return NextResponse.json({ id: project.id });
  } catch (err) {
    return handleRouteError(err);
  }
}
