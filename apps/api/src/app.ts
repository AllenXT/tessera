import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import Fastify, { type FastifyRequest, type FastifyServerOptions } from "fastify";
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import type { Redis } from "ioredis";
import { sql } from "drizzle-orm";
import { SESSION_COOKIE, SessionStore, type SessionUser } from "./auth/sessions.js";
import type { Config } from "./config.js";
import type { Db } from "./db/client.js";
import type { Bus } from "./lib/bus.js";
import { HttpError, unauthorized } from "./lib/errors.js";
import type { Jobs } from "./lib/jobs.js";
import type { Storage } from "./lib/storage.js";
import { authRoutes } from "./routes/auth.js";
import { commentRoutes } from "./routes/comments.js";
import { feedRoutes } from "./routes/feed.js";
import { notificationRoutes } from "./routes/notifications.js";
import { postRoutes } from "./routes/posts.js";
import { searchRoutes } from "./routes/search.js";
import { uploadRoutes } from "./routes/uploads.js";
import { userRoutes } from "./routes/users.js";

export type Deps = {
  config: Config;
  db: Db;
  redis: Redis;
  storage: Storage;
  jobs: Jobs;
  bus: Bus;
};

export type Ctx = Deps & { sessions: SessionStore };

declare module "fastify" {
  interface FastifyRequest {
    user: SessionUser | null;
    sessionToken: string | null;
  }
}

/** The authenticated user, or a 401. */
export function requireUser(req: FastifyRequest): SessionUser {
  if (!req.user) throw unauthorized();
  return req.user;
}

export async function buildApp(deps: Deps, opts: { logger?: FastifyServerOptions["logger"] } = {}) {
  const { config } = deps;
  const ctx: Ctx = {
    ...deps,
    sessions: new SessionStore(deps.db, config.SESSION_SECRET, config.SESSION_TTL_DAYS),
  };

  const app = Fastify({
    logger: opts.logger ?? { level: config.LOG_LEVEL },
    trustProxy: true,
    bodyLimit: 256 * 1024, // JSON only: media goes straight to object storage
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(cookie);
  await app.register(helmet, {
    // The API serves JSON; only the docs page renders HTML.
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "same-site" },
  });
  await app.register(rateLimit, {
    global: true,
    // Run after the session hook so limits can be keyed per user.
    hook: "preHandler",
    max: config.RATE_LIMIT_MAX,
    timeWindow: "1 minute",
    redis: deps.redis,
    nameSpace: `${config.REDIS_PREFIX}:ratelimit:`,
    // Keyed per user when logged in, per IP otherwise.
    keyGenerator: (req) => req.user?.id ?? req.ip,
    errorResponseBuilder: (_req, c) => ({
      statusCode: 429,
      error: "rate_limited",
      message: `Too many requests, retry in ${Math.ceil(c.ttl / 1000)}s`,
    }),
  });

  await app.register(swagger, {
    openapi: {
      info: { title: "Tessera API", version: "1.0.0", description: "Photo and video sharing API" },
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: "/api/docs" });

  app.decorateRequest("user", null);
  app.decorateRequest("sessionToken", null);
  app.addHook("onRequest", async (req) => {
    const token = req.cookies[SESSION_COOKIE];
    if (!token) return;
    req.sessionToken = token;
    req.user = await ctx.sessions.resolve(token);
  });

  app.setErrorHandler((err, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.code(400).send({
        error: "validation_error",
        message: "Request is invalid",
        details: err.validation.map((v) => ({ path: v.instancePath, message: v.message })),
      });
    }
    if (err instanceof HttpError) {
      return reply
        .code(err.statusCode)
        .send({ error: err.code, message: err.message, details: err.details });
    }
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) {
      req.log.error({ err }, "unhandled error");
      return reply.code(500).send({ error: "internal", message: "Something went wrong" });
    }
    return reply
      .code(status)
      .send({ error: (err as { code?: string }).code ?? "error", message: (err as Error).message });
  });

  app.setNotFoundHandler((req, reply) =>
    reply.code(404).send({ error: "not_found", message: `No route for ${req.method} ${req.url}` }),
  );

  app.get("/healthz", { config: { rateLimit: false } }, async () => ({ ok: true }));
  app.get("/readyz", { config: { rateLimit: false } }, async (_req, reply) => {
    try {
      await Promise.all([deps.db.execute(sql`select 1`), deps.redis.ping()]);
      return { ok: true };
    } catch {
      return reply.code(503).send({ ok: false });
    }
  });

  await app.register(
    async (api) => {
      await api.register(authRoutes(ctx));
      await api.register(userRoutes(ctx));
      await api.register(uploadRoutes(ctx));
      await api.register(postRoutes(ctx));
      await api.register(commentRoutes(ctx));
      await api.register(feedRoutes(ctx));
      await api.register(searchRoutes(ctx));
      await api.register(notificationRoutes(ctx));
    },
    { prefix: "/api" },
  );

  return app;
}

export type App = Awaited<ReturnType<typeof buildApp>>;
