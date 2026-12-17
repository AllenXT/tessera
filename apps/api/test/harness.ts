// Integration-test harness: a real Postgres database (fresh per test file),
// real Redis (isolated by key prefix) and real S3-compatible storage.
import { randomBytes } from "node:crypto";
import type { Worker } from "bullmq";
import pg from "pg";
import sharp from "sharp";
import { afterAll, beforeAll, expect } from "vitest";
import type { Media, PresignUploadResult } from "@tessera/shared";
import { buildApp, type App } from "../src/app.js";
import { loadConfig, type Config } from "../src/config.js";
import { runMigrations } from "../src/db/migrate.js";
import { createDeps } from "../src/deps.js";
import { startWorker } from "../src/jobs/worker.js";

const env = (k: string, d: string) => process.env[k] ?? d;
const PG_ADMIN = env("TEST_PG_ADMIN_URL", "postgres://tessera:tessera@localhost:5432/postgres");
const S3 = env("TEST_S3_ENDPOINT", "http://localhost:9000");

export type Harness = {
  app: App;
  config: Config;
  deps: ReturnType<typeof createDeps>;
  /** Starts the media worker in-process (most tests don't need it). */
  startWorker(): Worker;
};

export function useHarness(overrides: Record<string, string> = {}): Harness {
  const h = {} as Harness;
  const dbName = `tessera_test_${randomBytes(6).toString("hex")}`;
  const workers: Worker[] = [];

  beforeAll(async () => {
    const admin = new pg.Client({ connectionString: PG_ADMIN });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${dbName}`);
    await admin.end();
    const dbUrl = PG_ADMIN.replace(/\/[^/]*$/, `/${dbName}`);
    await runMigrations(dbUrl);

    h.config = loadConfig({
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      DATABASE_URL: dbUrl,
      REDIS_URL: env("TEST_REDIS_URL", "redis://localhost:6379"),
      REDIS_PREFIX: `test:${dbName}`,
      S3_ENDPOINT: S3,
      S3_PUBLIC_ENDPOINT: S3,
      S3_ACCESS_KEY: env("TEST_S3_ACCESS_KEY", "tessera"),
      S3_SECRET_KEY: env("TEST_S3_SECRET_KEY", "tessera-secret"),
      S3_BUCKET: "tessera-test",
      PUBLIC_MEDIA_URL: `${S3}/tessera-test`,
      SESSION_SECRET: "test-secret-test-secret-test-secret!",
      COOKIE_SECURE: "false",
      RATE_LIMIT_MAX: "100000",
      AUTH_RATE_LIMIT_MAX: "100000",
      ...overrides,
    });
    h.deps = createDeps(h.config);
    await h.deps.storage.ensureBucket(["http://localhost:5173"]);
    h.app = await buildApp(h.deps, { logger: process.env.TEST_LOG ? { level: "error" } : false });
    await h.app.ready();
    h.startWorker = () => {
      const w = startWorker(h.deps, { info() {}, warn() {}, error() {} });
      workers.push(w);
      return w;
    };
  });

  afterAll(async () => {
    await Promise.all(workers.map((w) => w.close()));
    await h.app?.close();
    await h.deps?.close();
    const admin = new pg.Client({ connectionString: PG_ADMIN });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.end();
  });

  return h;
}

/** A logged-in browser: remembers its session cookie across requests. */
export class Client {
  cookie = "";
  me!: { id: string; username: string };

  constructor(private h: Harness) {}

  async req<T = unknown>(method: string, url: string, body?: unknown) {
    const res = await this.h.app.inject({
      method: method as "GET",
      url,
      headers: this.cookie ? { cookie: this.cookie } : {},
      ...(body !== undefined && { payload: body as object }),
    });
    const set = res.headers["set-cookie"];
    for (const c of [set].flat()) {
      if (typeof c === "string" && c.startsWith("tessera_session=")) this.cookie = c.split(";")[0]!;
    }
    return {
      status: res.statusCode,
      body: (res.body ? res.json() : null) as T,
      headers: res.headers,
    };
  }

  get = <T = unknown>(url: string) => this.req<T>("GET", url);
  post = <T = unknown>(url: string, body: unknown = {}) => this.req<T>("POST", url, body);
  put = <T = unknown>(url: string, body: unknown = {}) => this.req<T>("PUT", url, body);
  patch = <T = unknown>(url: string, body: unknown = {}) => this.req<T>("PATCH", url, body);
  del = <T = unknown>(url: string) => this.req<T>("DELETE", url);
}

let counter = 0;
export async function signUp(h: Harness, name?: string): Promise<Client> {
  const c = new Client(h);
  const username = name ?? `user${Date.now().toString(36)}${counter++}`;
  const r = await c.post<{ id: string; username: string }>("/api/auth/register", {
    username,
    email: `${username}@example.com`,
    password: "correct horse battery",
  });
  expect(r.status).toBe(201);
  c.me = r.body;
  return c;
}

export async function makeJpeg(opts: { width?: number; height?: number; gps?: boolean } = {}) {
  const img = sharp({
    create: {
      width: opts.width ?? 800,
      height: opts.height ?? 600,
      channels: 3,
      background: "#3b82f6",
    },
  }).jpeg();
  if (opts.gps) img.withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "37/1 46/1 0/1" } });
  return img.toBuffer();
}

/** Presign -> PUT to storage -> complete, like the browser does. */
export async function upload(c: Client, data: Buffer, contentType = "image/jpeg"): Promise<string> {
  const p = await c.post<PresignUploadResult>("/api/uploads", { contentType, size: data.length });
  expect(p.status).toBe(201);
  const put = await fetch(p.body.uploadUrl, {
    method: "PUT",
    body: new Uint8Array(data),
    headers: p.body.headers,
  });
  expect(put.status).toBe(200);
  const done = await c.post<Media>(`/api/uploads/${p.body.mediaId}/complete`);
  expect(done.status).toBe(200);
  return p.body.mediaId;
}

export async function waitForMedia(c: Client, id: string, timeoutMs = 20_000): Promise<Media> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const r = await c.get<Media>(`/api/media/${id}`);
    if (r.body.status === "ready" || r.body.status === "failed") return r.body;
    if (Date.now() > deadline) throw new Error(`media ${id} still ${r.body.status}`);
    await new Promise((res) => setTimeout(res, 100));
  }
}

/** Uploads an image and creates a post with it. */
export async function createPost(c: Client, caption = "", ready = false) {
  const id = await upload(c, await makeJpeg());
  const r = await c.post<{ id: string }>("/api/posts", { caption, mediaIds: [id] });
  expect(r.status).toBe(201);
  if (ready) await waitForMedia(c, id);
  return r.body;
}
