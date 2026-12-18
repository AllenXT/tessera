import { and, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { CursorQuery, Notification, page } from "@tessera/shared";
import { requireUser, type Ctx } from "../app.js";
import { comments, media, notifications } from "../db/schema.js";
import { loadUserSummaries, toPage } from "../services/views.js";

const HEARTBEAT_MS = 25_000;

export const notificationRoutes =
  (ctx: Ctx): FastifyPluginAsyncZod =>
  async (app) => {
    app.get(
      "/notifications",
      {
        schema: {
          tags: ["notifications"],
          querystring: CursorQuery,
          response: { 200: page(Notification) },
        },
      },
      async (req) => {
        const me = requireUser(req);
        const { cursor, limit } = req.query;
        const rows = await ctx.db
          .select({ n: notifications, commentBody: comments.body })
          .from(notifications)
          .leftJoin(comments, eq(comments.id, notifications.commentId))
          .where(
            and(
              eq(notifications.recipientId, me.id),
              cursor ? lt(notifications.id, cursor) : undefined,
            ),
          )
          .orderBy(desc(notifications.id))
          .limit(limit + 1);
        const p = toPage(
          rows.map((r) => ({ ...r, id: r.n.id })),
          limit,
        );
        const postIds = [
          ...new Set(p.items.map((r) => r.n.postId).filter((x): x is string => !!x)),
        ];
        const [actors, covers] = await Promise.all([
          loadUserSummaries(
            ctx.db,
            ctx.storage,
            p.items.map((r) => r.n.actorId),
          ),
          postIds.length
            ? ctx.db
                .select({ postId: media.postId, variants: media.variants, status: media.status })
                .from(media)
                .where(and(inArray(media.postId, postIds), eq(media.position, 0)))
            : Promise.resolve([]),
        ]);
        const thumbByPost = new Map(
          covers
            .filter((c) => c.status === "ready" && c.variants.thumb)
            .map((c) => [c.postId!, ctx.storage.publicUrl(c.variants.thumb!)]),
        );
        return {
          items: p.items.map(({ n, commentBody }) => ({
            id: n.id,
            type: n.type,
            actor: actors.get(n.actorId)!,
            postId: n.postId,
            postThumbUrl: n.postId ? (thumbByPost.get(n.postId) ?? null) : null,
            commentBody: commentBody ?? null,
            read: n.readAt !== null,
            createdAt: n.createdAt.toISOString(),
          })),
          nextCursor: p.nextCursor,
        };
      },
    );

    app.get(
      "/notifications/unread-count",
      {
        schema: {
          tags: ["notifications"],
          response: { 200: z.object({ count: z.number().int() }) },
        },
      },
      async (req) => {
        const me = requireUser(req);
        const [{ count } = { count: 0 }] = await ctx.db
          .select({ count: sql<number>`count(*)::int` })
          .from(notifications)
          .where(and(eq(notifications.recipientId, me.id), isNull(notifications.readAt)));
        return { count };
      },
    );

    app.post(
      "/notifications/read",
      { schema: { tags: ["notifications"], response: { 204: z.null() } } },
      async (req, reply) => {
        const me = requireUser(req);
        await ctx.db
          .update(notifications)
          .set({ readAt: new Date() })
          .where(and(eq(notifications.recipientId, me.id), isNull(notifications.readAt)));
        return reply.code(204).send(null);
      },
    );

    /**
     * Server-Sent Events: a long-lived HTTP response the server writes events
     * into. Simpler than WebSockets for one-way server -> browser pushes, sends
     * the session cookie automatically, and EventSource reconnects by itself.
     */
    app.get(
      "/notifications/stream",
      {
        config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
        schema: { tags: ["notifications"], hide: true },
      },
      async (req, reply) => {
        const me = requireUser(req);
        reply.hijack();
        const res = reply.raw;
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no", // disable proxy buffering (nginx)
        });
        res.write("retry: 5000\n\n");

        // Listen for the disconnect before awaiting anything: an event emitted
        // while we wait for Redis would otherwise be missed, leaking the
        // subscription and the heartbeat timer.
        let closed = false;
        let cleanup = () => {};
        res.once("close", () => {
          closed = true;
          cleanup();
        });

        const unsubscribe = await ctx.bus.subscribe(me.id, (payload) => {
          res.write(`event: notification\ndata: ${payload}\n\n`);
        });
        if (closed) {
          await unsubscribe();
          return;
        }
        const heartbeat = setInterval(() => res.write(": ping\n\n"), HEARTBEAT_MS);
        cleanup = () => {
          clearInterval(heartbeat);
          void unsubscribe();
        };
      },
    );
  };
