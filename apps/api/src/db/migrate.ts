import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb } from "./client.js";

// Works from src/ (tsx) and from dist/ (bundled): drizzle/ sits next to both.
const here = path.dirname(fileURLToPath(import.meta.url));
export const migrationsFolder = path.resolve(
  here,
  here.endsWith("db") ? "../../drizzle" : "../drizzle",
);

export async function runMigrations(url: string): Promise<void> {
  const { db, pool } = createDb(url);
  try {
    await migrate(db, { migrationsFolder });
  } finally {
    await pool.end();
  }
}

// `node dist/migrate.js` / `pnpm db:migrate`
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  await runMigrations(url);
  console.log("migrations applied");
}
