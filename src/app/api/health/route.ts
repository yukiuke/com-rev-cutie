import { NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { redis } from "@/lib/redis";

export const dynamic = "force-dynamic";

async function check(fn: () => Promise<unknown>): Promise<"ok" | "error"> {
  try {
    await Promise.race([
      fn(),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 2000)),
    ]);
    return "ok";
  } catch {
    return "error";
  }
}

export async function GET() {
  const [postgres, redisStatus] = await Promise.all([
    check(() => sql()`SELECT 1`),
    check(() => redis().ping()),
  ]);
  const healthy = postgres === "ok" && redisStatus === "ok";
  return NextResponse.json(
    { status: healthy ? "ok" : "degraded", postgres, redis: redisStatus },
    { status: healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
