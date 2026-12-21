import { NextResponse } from "next/server";
import { clientIp, handleRouteError, jsonError, readJson, requireActor } from "@/lib/api";
import { db } from "@/lib/db";
import { searchProjects } from "@/lib/queries";
import { rateLimit } from "@/lib/rateLimit";
import { createProject } from "@/lib/services/mutations";
import { createProjectSchema, projectSearchSchema } from "@/lib/validation/schemas";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const rl = await rateLimit("search", clientIp(req));
    if (!rl.allowed) return jsonError(429, "Too many searches. Slow down a bit.");
    const params = Object.fromEntries(new URL(req.url).searchParams);
    const input = projectSearchSchema.parse(params);
    const results = await searchProjects(input);
    return NextResponse.json(
      { results },
      { headers: { "Cache-Control": "public, max-age=15, stale-while-revalidate=60" } },
    );
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: Request) {
  try {
    const actor = await requireActor();
    const input = await readJson(req, createProjectSchema);
    const project = await createProject(db(), actor, input);
    return NextResponse.json({ project }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
