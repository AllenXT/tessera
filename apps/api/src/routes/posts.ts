import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { CreatePostInput, extractHashtags, extractMentions, Post } from "@tessera/shared";
import { requireUser, type Ctx } from "../app.js";
import type { Tx } from "../db/client.js";
import { hashtags, likes, media, postHashtags, posts, saves, users } from "../db/schema.js";
import { badRequest, forbidden, notFound } from "../lib/errors.js";
import { newId } from "../lib/ids.js";
import { makePublisher, recordNotifications, resolveMentions } from "../services/notify.js";
import { hydratePosts } from "../services/views.js";

const IdParams = z.object({ id: z.uuid() });
const Toggle = z.object({ likeCount: z.number().int(), likedByMe: z.boolean() });
const SaveToggle = z.object({ savedByMe: z.boolean() });

async function linkHashtags(tx: Tx, postId: string, caption: string) {
  const tags = extractHashtags(caption).slice(0, 30);
  if (tags.length === 0) return;
  await tx
    .insert(hashtags)
    .values(tags.map((tag) => ({ tag })))
    .onConflictDoNothing();
  const rows = await tx
    .select({ id: hashtags.id })
    .from(hashtags)
    .where(inArray(hashtags.tag, tags));
  await tx.insert(postHashtags).values(rows.map((r) => ({ postId, hashtagId: r.id })));
}

export const postRoutes =
  (ctx: Ctx): FastifyPluginAsyncZod =>
  async (app) => {
    const publish = makePublisher(ctx.bus, app.log);

    const loadPost = async (id: string, viewerId: string | null) => {
      const [row] = await ctx.db.select().from(posts).where(eq(posts.id, id));
      if (!row) throw notFound("Post");
      return (await hydratePosts(ctx.db, ctx.storage, [row], viewerId))[0]!;
    };

    app.post(
      "/posts",
      {
        config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
        schema: { tags: ["posts"], body: CreatePostInput, response: { 201: Post } },
      },
      async (req, reply) => {
        const me = requireUser(req);
        const { caption, mediaIds } = req.body;
        if (new Set(mediaIds).size !== mediaIds.length) throw badRequest("Duplicate media");
        const postId = newId();

        const mentioned = await ctx.db.transaction(async (tx) => {
          // Lock the media rows so the same upload cannot join two posts.
          const owned = await tx
            .select({ id: media.id, status: media.status })
            .from(media)
            .where(and(inArray(media.id, mediaIds), eq(media.ownerId, me.id), isNull(media.postId)))
            .for("update");
          const usable = owned.filter((m) => m.status === "processing" || m.status === "ready");
          if (usable.length !== mediaIds.length) {
            throw badRequest("Every item must be one of your completed, unused uploads");
          }
          await tx.insert(posts).values({ id: postId, authorId: me.id, caption });
          for (const [position, id] of mediaIds.entries()) {
            await tx.update(media).set({ postId, position }).where(eq(media.id, id));
          }
          await tx
            .update(users)
            .set({ postCount: sql`${users.postCount} + 1` })
            .where(eq(users.id, me.id));
          await linkHashtags(tx, postId, caption);
          const mentionIds = await resolveMentions(tx, extractMentions(caption));
          return recordNotifications(tx, {
            type: "mention",
            actorId: me.id,
            recipientIds: mentionIds,
            postId,
          });
        });
        await publish(mentioned, "mention", postId);
        return reply.code(201).send(await loadPost(postId, me.id));
      },
    );

    app.get(
      "/posts/:id",
      { schema: { tags: ["posts"], params: IdParams, response: { 200: Post } } },
      async (req) => loadPost(req.params.id, req.user?.id ?? null),
    );

    app.delete(
      "/posts/:id",
      { schema: { tags: ["posts"], params: IdParams, response: { 204: z.null() } } },
      async (req, reply) => {
        const me = requireUser(req);
        const keys = await ctx.db.transaction(async (tx) => {
          const [post] = await tx
            .select()
            .from(posts)
            .where(eq(posts.id, req.params.id))
            .for("update");
          if (!post) throw notFound("Post");
          // Authorization is enforced here, not just by hiding the button in the UI.
          if (post.authorId !== me.id) throw forbidden("You can only delete your own posts");
          const items = await tx.delete(media).where(eq(media.postId, post.id)).returning();
          await tx.delete(posts).where(eq(posts.id, post.id));
          await tx
            .update(users)
            .set({ postCount: sql`${users.postCount} - 1` })
            .where(eq(users.id, me.id));
          return items.flatMap((m) => [m.originalKey, ...Object.values(m.variants)]);
        });
        // Object deletion is slow and retryable, so it runs in the background.
        await ctx.jobs.deleteObjects(keys);
        return reply.code(204).send(null);
      },
    );

    app.put(
      "/posts/:id/like",
      { schema: { tags: ["posts"], params: IdParams, response: { 200: Toggle } } },
      async (req) => {
        const me = requireUser(req);
        const { count, notified } = await ctx.db.transaction(async (tx) => {
          const [post] = await tx
            .select({ authorId: posts.authorId })
            .from(posts)
            .where(eq(posts.id, req.params.id));
          if (!post) throw notFound("Post");
          // The (user, post) primary key makes a double like a no-op, even under races.
          const inserted = await tx
            .insert(likes)
            .values({ userId: me.id, postId: req.params.id })
            .onConflictDoNothing()
            .returning();
          const delta = inserted.length;
          const [p] = await tx
            .update(posts)
            .set({ likeCount: sql`${posts.likeCount} + ${delta}` })
            .where(eq(posts.id, req.params.id))
            .returning({ likeCount: posts.likeCount });
          const notified = delta
            ? await recordNotifications(tx, {
                type: "like",
                actorId: me.id,
                recipientIds: [post.authorId],
                postId: req.params.id,
              })
            : [];
          return { count: p!.likeCount, notified };
        });
        await publish(notified, "like", req.params.id);
        return { likeCount: count, likedByMe: true };
      },
    );

    app.delete(
      "/posts/:id/like",
      { schema: { tags: ["posts"], params: IdParams, response: { 200: Toggle } } },
      async (req) => {
        const me = requireUser(req);
        const count = await ctx.db.transaction(async (tx) => {
          const deleted = await tx
            .delete(likes)
            .where(and(eq(likes.userId, me.id), eq(likes.postId, req.params.id)))
            .returning();
          const [p] = await tx
            .update(posts)
            .set({ likeCount: sql`${posts.likeCount} - ${deleted.length}` })
            .where(eq(posts.id, req.params.id))
            .returning({ likeCount: posts.likeCount });
          if (!p) throw notFound("Post");
          return p.likeCount;
        });
        return { likeCount: count, likedByMe: false };
      },
    );

    app.put(
      "/posts/:id/save",
      { schema: { tags: ["posts"], params: IdParams, response: { 200: SaveToggle } } },
      async (req) => {
        const me = requireUser(req);
        const [post] = await ctx.db
          .select({ id: posts.id })
          .from(posts)
          .where(eq(posts.id, req.params.id));
        if (!post) throw notFound("Post");
        await ctx.db
          .insert(saves)
          .values({ userId: me.id, postId: post.id, id: newId() })
          .onConflictDoNothing();
        return { savedByMe: true };
      },
    );

    app.delete(
      "/posts/:id/save",
      { schema: { tags: ["posts"], params: IdParams, response: { 200: SaveToggle } } },
      async (req) => {
        const me = requireUser(req);
        await ctx.db
          .delete(saves)
          .where(and(eq(saves.userId, me.id), eq(saves.postId, req.params.id)));
        return { savedByMe: false };
      },
    );
  };
