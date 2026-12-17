import { and, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { CursorQuery, page, Post } from "@tessera/shared";
import { requireUser, type Ctx } from "../app.js";
import { follows, hashtags, postHashtags, posts } from "../db/schema.js";
import { hydratePosts, toPage } from "../services/views.js";

/**
 * Home feed, built with fan-out on read: at request time, merge the newest
 * posts of everyone I follow (plus mine) with one indexed query on
 * posts(author_id, id). Simple and always fresh; see docs/feed-design.md for
 * when fan-out on write (precomputed per-user timelines) becomes worth it.
 */
export const feedRoutes =
  (ctx: Ctx): FastifyPluginAsyncZod =>
  async (app) => {
    app.get(
      "/feed",
      { schema: { tags: ["feed"], querystring: CursorQuery, response: { 200: page(Post) } } },
      async (req) => {
        const me = requireUser(req);
        const { cursor, limit } = req.query;
        const followees = ctx.db
          .select({ id: follows.followeeId })
          .from(follows)
          .where(eq(follows.followerId, me.id));
        const rows = await ctx.db
          .select()
          .from(posts)
          .where(
            and(
              or(eq(posts.authorId, me.id), inArray(posts.authorId, followees)),
              cursor ? lt(posts.id, cursor) : undefined,
            ),
          )
          .orderBy(desc(posts.id))
          .limit(limit + 1);
        const p = toPage(rows, limit);
        return {
          items: await hydratePosts(ctx.db, ctx.storage, p.items, me.id),
          nextCursor: p.nextCursor,
        };
      },
    );

    // Everyone's newest posts.
    app.get(
      "/explore",
      { schema: { tags: ["feed"], querystring: CursorQuery, response: { 200: page(Post) } } },
      async (req) => {
        const { cursor, limit } = req.query;
        const rows = await ctx.db
          .select()
          .from(posts)
          .where(cursor ? lt(posts.id, cursor) : undefined)
          .orderBy(desc(posts.id))
          .limit(limit + 1);
        const p = toPage(rows, limit);
        return {
          items: await hydratePosts(ctx.db, ctx.storage, p.items, req.user?.id ?? null),
          nextCursor: p.nextCursor,
        };
      },
    );

    app.get(
      "/tags/:tag/posts",
      {
        schema: {
          tags: ["feed"],
          params: z.object({ tag: z.string().trim().toLowerCase().min(1).max(64) }),
          querystring: CursorQuery,
          response: { 200: page(Post).extend({ postCount: z.number().int() }) },
        },
      },
      async (req) => {
        const { cursor, limit } = req.query;
        const [tag] = await ctx.db.select().from(hashtags).where(eq(hashtags.tag, req.params.tag));
        if (!tag) return { items: [], nextCursor: null, postCount: 0 };
        const [{ count } = { count: 0 }] = await ctx.db
          .select({ count: sql<number>`count(*)::int` })
          .from(postHashtags)
          .where(eq(postHashtags.hashtagId, tag.id));
        const rows = await ctx.db
          .select({ post: posts })
          .from(postHashtags)
          .innerJoin(posts, eq(posts.id, postHashtags.postId))
          .where(and(eq(postHashtags.hashtagId, tag.id), cursor ? lt(posts.id, cursor) : undefined))
          .orderBy(desc(posts.id))
          .limit(limit + 1);
        const p = toPage(
          rows.map((r) => r.post),
          limit,
        );
        return {
          items: await hydratePosts(ctx.db, ctx.storage, p.items, req.user?.id ?? null),
          nextCursor: p.nextCursor,
          postCount: count,
        };
      },
    );
  };
