import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { runMigrations } from "./db/migrate.js";
import { createDeps } from "./deps.js";

const config = loadConfig();
await runMigrations(config.DATABASE_URL);
const deps = createDeps(config);
await deps.storage.ensureBucket(config.WEB_ORIGINS);

const app = await buildApp(deps, {
  logger:
    config.NODE_ENV === "development"
      ? { level: config.LOG_LEVEL, transport: { target: "pino-pretty" } }
      : { level: config.LOG_LEVEL },
});

const shutdown = async (signal: string) => {
  app.log.info({ signal }, "shutting down");
  await app.close(); // stops accepting, drains in-flight requests
  await deps.close();
  process.exit(0);
};
process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

await app.listen({ port: config.PORT, host: config.HOST });
