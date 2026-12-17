import { Worker } from "bullmq";
import { pino } from "pino";
import { SessionStore } from "./auth/sessions.js";
import { loadConfig } from "./config.js";
import { createDeps } from "./deps.js";
import { startWorker } from "./jobs/worker.js";

const config = loadConfig();
const log = pino({ level: config.LOG_LEVEL });
const deps = createDeps(config);
const worker: Worker = startWorker(deps, log);

// Housekeeping: drop expired sessions hourly.
const sessions = new SessionStore(deps.db, config.SESSION_SECRET, config.SESSION_TTL_DAYS);
const sweep = setInterval(() => {
  sessions.purgeExpired().then(
    (n) => n && log.info({ n }, "purged expired sessions"),
    (err) => log.warn({ err }, "session purge failed"),
  );
}, 3600_000);

const shutdown = async () => {
  clearInterval(sweep);
  await worker.close(); // lets running jobs finish
  await deps.close();
  process.exit(0);
};
process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
log.info("worker started");
