import { Queue } from "bullmq";
import type { Redis } from "ioredis";

export const MEDIA_QUEUE = "media";

export type JobData =
  { type: "process-media"; mediaId: string } | { type: "delete-objects"; keys: string[] };

/** Background work, executed by the worker process (src/worker.ts). */
export interface Jobs {
  processMedia(mediaId: string): Promise<void>;
  deleteObjects(keys: string[]): Promise<void>;
  close(): Promise<void>;
}

export function createJobs(connection: Redis, prefix: string): Jobs {
  const queue = new Queue<JobData>(MEDIA_QUEUE, {
    connection,
    prefix,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 2000 },
      removeOnComplete: 1000,
      removeOnFail: 5000,
    },
  });
  return {
    async processMedia(mediaId) {
      // jobId dedupes: completing an upload twice enqueues one job.
      await queue.add(
        "process-media",
        { type: "process-media", mediaId },
        { jobId: `media-${mediaId}` },
      );
    },
    async deleteObjects(keys) {
      if (keys.length > 0) await queue.add("delete-objects", { type: "delete-objects", keys });
    },
    close: () => queue.close(),
  };
}
