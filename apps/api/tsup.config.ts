import { defineConfig } from "tsup";

// Bundle our own code (including the TypeScript-source @tessera/shared
// package) into plain ESM; keep npm dependencies external.
export default defineConfig({
  entry: ["src/server.ts", "src/worker.ts", "src/db/migrate.ts"],
  format: "esm",
  platform: "node",
  target: "node22",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  noExternal: ["@tessera/shared"],
});
