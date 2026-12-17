import type { Config } from "./config.js";
import type { Deps } from "./app.js";
import { createDb } from "./db/client.js";
import { createBus } from "./lib/bus.js";
import { createJobs } from "./lib/jobs.js";
import { createRedis } from "./lib/redis.js";
import { createStorage } from "./lib/storage.js";

/** Connects to Postgres, Redis and object storage. */
export function createDeps(config: Config): Deps & { close(): Promise<void> } {
  const { db, pool } = createDb(config.DATABASE_URL);
  const redis = createRedis(config.REDIS_URL);
  const subscriber = createRedis(config.REDIS_URL); // a subscribed connection cannot run other commands
  const jobs = createJobs(redis, config.REDIS_PREFIX);
  const bus = createBus(redis, subscriber, config.REDIS_PREFIX);
  return {
    config,
    db,
    redis,
    storage: createStorage(config),
    jobs,
    bus,
    async close() {
      await jobs.close();
      await bus.close();
      await redis.quit();
      await pool.end();
    },
  };
}
