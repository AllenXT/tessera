import { z } from "zod";

const bool = z.enum(["true", "false", "1", "0"]).transform((v) => v === "true" || v === "1");

const Env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(3000),
  HOST: z.string().default("0.0.0.0"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),

  // The API talks to object storage at S3_ENDPOINT; browsers upload to
  // S3_PUBLIC_ENDPOINT (different inside Docker, where "storage:9000" is not
  // resolvable from the host) and read processed media from PUBLIC_MEDIA_URL.
  S3_ENDPOINT: z.string().url(),
  S3_PUBLIC_ENDPOINT: z.string().url(),
  S3_REGION: z.string().default("us-east-1"),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  S3_BUCKET: z.string().min(3),
  S3_FORCE_PATH_STYLE: bool.default(true),
  PUBLIC_MEDIA_URL: z.string().url(),

  SESSION_SECRET: z.string().min(32),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
  COOKIE_SECURE: bool.default(true),

  /** Browser origins allowed to upload to the bucket directly (CORS). */
  WEB_ORIGINS: z
    .string()
    .default("http://localhost:5173,http://localhost:8080")
    .transform((s) =>
      s
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean),
    ),
  /** Prefix for Redis keys, queues and channels (lets tests share one Redis). */
  REDIS_PREFIX: z.string().default("tessera"),

  FFMPEG_PATH: z.string().default("ffmpeg"),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  /** Per-IP limit on login/register attempts per minute. */
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
});

export type Config = z.infer<typeof Env>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}
