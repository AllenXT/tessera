import { Worker } from "bullmq";
import type { Logger } from "pino";
import type { Deps } from "../app.js";
import { MEDIA_QUEUE, type JobData } from "../lib/jobs.js";
import { processMedia } from "./processMedia.js";

/** Consumes the media queue. Used by the worker process and by tests. */
export function startWorker(
  deps: Deps,
  log: Pick<Logger, "info" | "warn" | "error">,
  concurrency = 2,
): Worker {
  const worker = new Worker<JobData>(
    MEDIA_QUEUE,
    async (job) => {
      const data = job.data;
      if (data.type === "process-media") {
        const final = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
        await processMedia(
          { db: deps.db, storage: deps.storage, ffmpegPath: deps.config.FFMPEG_PATH },
          data.mediaId,
          final,
        );
        log.info({ mediaId: data.mediaId }, "media processed");
      } else if (data.type === "delete-objects") {
        await deps.storage.delete(data.keys);
      }
    },
    { connection: deps.redis.duplicate(), prefix: deps.config.REDIS_PREFIX, concurrency },
  );
  worker.on("failed", (job, err) => log.warn({ jobId: job?.id, err: err.message }, "job failed"));
  return worker;
}
