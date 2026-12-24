import { NextResponse } from "next/server";
import { z } from "zod";
import { handleRouteError, readJson, requireActor } from "@/lib/api";
import { db } from "@/lib/db";
import { submitReview, submitSecurityReport } from "@/lib/services/mutations";
import { createReviewSchema, createSecurityReportSchema } from "@/lib/validation/schemas";

export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("review"), data: createReviewSchema }),
  z.strictObject({ kind: z.literal("security_report"), data: createSecurityReportSchema }),
]);

export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    const body = await readJson(req, bodySchema);
    if (body.kind === "review") {
      const review = await submitReview(db(), actor, body.data);
      return NextResponse.json({ review }, { status: 201 });
    }
    const report = await submitSecurityReport(db(), actor, body.data);
    return NextResponse.json({ report }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
