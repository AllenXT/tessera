import { eq, or } from "drizzle-orm";
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { LoginInput, Me, RegisterInput } from "@tessera/shared";
import { requireUser, type Ctx } from "../app.js";
import { dummyHash, hashPassword, verifyPassword } from "../auth/password.js";
import { SESSION_COOKIE } from "../auth/sessions.js";
import { media, users } from "../db/schema.js";
import { conflict, HttpError, unauthorized } from "../lib/errors.js";
import { newId } from "../lib/ids.js";
import { userSummaryColumns, userSummaryDto } from "../services/views.js";

export const authRoutes =
  (ctx: Ctx): FastifyPluginAsyncZod =>
  async (app) => {
    // Brute-force protection on top of the global limit.
    const authRateLimit = {
      rateLimit: { max: ctx.config.AUTH_RATE_LIMIT_MAX, timeWindow: "1 minute" },
    };

    const setSessionCookie = (reply: FastifyReply, token: string) =>
      reply.setCookie(SESSION_COOKIE, token, {
        path: "/",
        httpOnly: true,
        // Lax: the cookie is not sent on cross-site POST/DELETE, which blocks CSRF.
        sameSite: "lax",
        secure: ctx.config.COOKIE_SECURE,
        maxAge: ctx.sessions.ttlSeconds,
      });

    const loadMe = async (id: string) => {
      const [row] = await ctx.db
        .select({ ...userSummaryColumns, email: users.email, bio: users.bio })
        .from(users)
        .leftJoin(media, eq(media.id, users.avatarMediaId))
        .where(eq(users.id, id));
      if (!row) throw unauthorized();
      return { ...userSummaryDto(row, ctx.storage), email: row.email, bio: row.bio };
    };

    app.post(
      "/auth/register",
      {
        config: authRateLimit,
        schema: { tags: ["auth"], body: RegisterInput, response: { 201: Me } },
      },
      async (req, reply) => {
        const { username, email, password, displayName } = req.body;
        const taken = await ctx.db
          .select({ username: users.username, email: users.email })
          .from(users)
          .where(or(eq(users.username, username), eq(users.email, email)));
        if (taken.length > 0) {
          const field = taken.some((t) => t.username === username) ? "username" : "email";
          throw conflict(`That ${field} is already taken`, { field });
        }
        const id = newId();
        try {
          await ctx.db.insert(users).values({
            id,
            username,
            email,
            passwordHash: await hashPassword(password),
            displayName: displayName ?? username,
          });
        } catch (err) {
          // A concurrent registration won the race on the unique index.
          if ((err as { code?: string }).code === "23505")
            throw conflict("Username or email already taken");
          throw err;
        }
        setSessionCookie(reply, await ctx.sessions.create(id, req.headers["user-agent"]));
        return reply.code(201).send(await loadMe(id));
      },
    );

    app.post(
      "/auth/login",
      {
        config: authRateLimit,
        schema: { tags: ["auth"], body: LoginInput, response: { 200: Me } },
      },
      async (req, reply) => {
        const { login, password } = req.body;
        const [user] = await ctx.db
          .select({ id: users.id, passwordHash: users.passwordHash })
          .from(users)
          .where(or(eq(users.username, login), eq(users.email, login)))
          .limit(1);
        const ok = await verifyPassword(user?.passwordHash ?? (await dummyHash()), password);
        if (!user || !ok)
          throw new HttpError(401, "invalid_credentials", "Wrong username or password");
        setSessionCookie(reply, await ctx.sessions.create(user.id, req.headers["user-agent"]));
        return loadMe(user.id);
      },
    );

    app.post(
      "/auth/logout",
      { schema: { tags: ["auth"], response: { 204: z.null() } } },
      async (req, reply) => {
        if (req.sessionToken) await ctx.sessions.destroy(req.sessionToken);
        reply.clearCookie(SESSION_COOKIE, { path: "/" });
        return reply.code(204).send(null);
      },
    );

    app.get("/auth/me", { schema: { tags: ["auth"], response: { 200: Me } } }, async (req) =>
      loadMe(requireUser(req).id),
    );
  };
