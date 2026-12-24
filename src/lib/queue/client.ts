import { Queue, type ConnectionOptions } from "bullmq";
import { RECALCULATE_QUEUE, TELEMETRY_QUEUE } from "@/lib/constants";
import { env } from "@/lib/env";

export interface RecalculateJobData {
  projectId: string;
}

export interface TelemetryJobData {
  projectId?: string;
  sweep?: boolean;
  /** Daily maintenance: delete IP events older than IP_RETENTION_DAYS. */
  purgeIpEvents?: boolean;
}

export function queueConnection(): ConnectionOptions {
  return { url: env().REDIS_URL, maxRetriesPerRequest: null };
}

const globalForQueues = globalThis as unknown as {
  scoresQueue?: Queue<RecalculateJobData>;
  telemetryQueue?: Queue<TelemetryJobData>;
};

const defaultJobOptions = {
  attempts: 3,
  backoff: { type: "exponential" as const, delay: 2000 },
  removeOnComplete: { count: 500 },
  removeOnFail: { count: 1000 },
};

export function scoresQueue(): Queue<RecalculateJobData> {
  globalForQueues.scoresQueue ??= new Queue<RecalculateJobData>(RECALCULATE_QUEUE, {
    connection: queueConnection(),
    defaultJobOptions,
  });
  return globalForQueues.scoresQueue;
}

export function telemetryQueue(): Queue<TelemetryJobData> {
  globalForQueues.telemetryQueue ??= new Queue<TelemetryJobData>(TELEMETRY_QUEUE, {
    connection: queueConnection(),
    defaultJobOptions,
  });
  return globalForQueues.telemetryQueue;
}

const DEBOUNCE_MS = 1500;

/** Debounced per project so bursts of mutations collapse into one recalculation. */
export async function enqueueRecalculate(projectId: string): Promise<void> {
  await scoresQueue().add(
    "recalculate-project",
    { projectId },
    {
      delay: DEBOUNCE_MS,
      deduplication: {
        id: `recalc:${projectId}`,
        ttl: DEBOUNCE_MS,
        extend: true,
        replace: true,
        keepLastIfActive: true,
      },
    },
  );
}

/**
 * Pass `releaseId` for a newly published release so its VirusTotal lookup isn't
 * swallowed by a sync of the same project that ran within the dedup window.
 */
export async function enqueueTelemetrySync(projectId: string, releaseId?: string): Promise<void> {
  const id = releaseId ? `telemetry:${projectId}:${releaseId}` : `telemetry:${projectId}`;
  await telemetryQueue().add("sync-repo-telemetry", { projectId }, { deduplication: { id, ttl: 60_000 } });
}
