import { Worker } from "bullmq";
import { isNotNull } from "drizzle-orm";
import { projects } from "@db/schema";
import { RECALCULATE_QUEUE, TELEMETRY_QUEUE } from "@/lib/constants";
import { db, sql } from "@/lib/db";
import { env } from "@/lib/env";
import { runMigrations } from "@/lib/migrate";
import { purgeIpEvents } from "@/lib/services/access";
import {
  enqueueRecalculate,
  enqueueTelemetrySync,
  queueConnection,
  scoresQueue,
  telemetryQueue,
  type RecalculateJobData,
  type TelemetryJobData,
} from "@/lib/queue/client";
import { recalculateProject } from "./jobs/recalculateScores";
import { syncRepoTelemetry } from "./jobs/syncRepoTelemetry";

const SWEEP_EVERY_MS = 6 * 60 * 60 * 1000;
const PURGE_IP_EVERY_MS = 24 * 60 * 60 * 1000;

async function main() {
  if (process.env.RUN_MIGRATIONS !== "false") {
    await runMigrations(env().DATABASE_URL);
    console.log("[worker] migrations up to date");
  }

  const scores = new Worker<RecalculateJobData>(
    RECALCULATE_QUEUE,
    async (job) => {
      const summary = await recalculateProject(db(), job.data.projectId);
      return summary ? { signal: summary.compositeSignalScore, sti: summary.securityTrustIndex } : null;
    },
    { connection: queueConnection(), concurrency: 4 },
  );

  const telemetry = new Worker<TelemetryJobData>(
    TELEMETRY_QUEUE,
    async (job) => {
      if (job.data.purgeIpEvents) {
        return { purged: await purgeIpEvents(db(), env().IP_RETENTION_DAYS) };
      }
      if (job.data.sweep) {
        const rows = await db()
          .select({ id: projects.id })
          .from(projects)
          .where(isNotNull(projects.repoUrl));
        for (const { id } of rows) await enqueueTelemetrySync(id);
        return { queued: rows.length };
      }
      if (!job.data.projectId) return null;
      const result = await syncRepoTelemetry(db(), job.data.projectId);
      if (result.changed) await enqueueRecalculate(job.data.projectId);
      return result;
    },
    // Low concurrency keeps us well inside unauthenticated GitHub/GitLab/VT rate limits.
    { connection: queueConnection(), concurrency: 1, limiter: { max: 4, duration: 60_000 } },
  );

  await telemetryQueue().upsertJobScheduler(
    "telemetry-sweep",
    { every: SWEEP_EVERY_MS },
    { name: "telemetry-sweep", data: { sweep: true } },
  );

  await telemetryQueue().upsertJobScheduler(
    "purge-ip-events",
    { every: PURGE_IP_EVERY_MS },
    { name: "purge-ip-events", data: { purgeIpEvents: true } },
  );

  for (const w of [scores, telemetry]) {
    w.on("failed", (job, err) => console.error(`[worker] ${w.name}#${job?.id} failed:`, err.message));
    w.on("completed", (job) => console.log(`[worker] ${w.name}#${job.id} done`, JSON.stringify(job.returnvalue)));
  }
  console.log("[worker] listening on queues:", RECALCULATE_QUEUE, TELEMETRY_QUEUE);

  const shutdown = async (signal: string) => {
    console.log(`[worker] ${signal} received, draining...`);
    await Promise.allSettled([scores.close(), telemetry.close()]);
    await Promise.allSettled([scoresQueue().close(), telemetryQueue().close(), sql().end()]);
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err) => {
  console.error("[worker] fatal:", err);
  process.exit(1);
});
