import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { Comment, CreateCommentInput, CursorQuery, extractMentions, page } from "@tessera/shared";
import { requireUser, type Ctx } from "../app.js";
import { comments, posts } from "../db/schema.js";
import { forbidden, notFound } from "../lib/errors.js";
import { newId } from "../lib/ids.js";
import { makePublisher, recordNotifications, resolveMentions } from "../services/notify.js";
import { loadUserSummaries, toPage } from "../services/views.js";

const PostParams = z.object({ id: z.uuid() });

export const commentRoutes =
  (ctx: Ctx): FastifyPluginAsyncZod =>
  async (app) => {
    const publish = makePublisher(ctx.bus, app.log);

    // Comments read oldest-first, like a conversation.
    app.get(
      "/posts/:id/comments",
      {
        schema: {
          tags: ["comments"],
          params: PostParams,
          querystring: CursorQuery,
          response: { 200: page(Comment) },
        },
      },
      async (req) => {
        const { cursor, limit } = req.query;
        const [post] = await ctx.db
          .select({ authorId: posts.authorId })
          .from(posts)
          .where(eq(posts.id, req.params.id));
        if (!post) throw notFound("Post");
        const rows = await ctx.db
          .select()
          .from(comments)
          .where(
            and(eq(comments.postId, req.params.id), cursor ? gt(comments.id, cursor) : undefined),
          )
          .orderBy(asc(comments.id))
          .limit(limit + 1);
        const p = toPage(rows, limit);
        const authors = await loadUserSummaries(
          ctx.db,
          ctx.storage,
          p.items.map((c) => c.authorId),
        );
        const viewer = req.user?.id;
        return {
          items: p.items.map((c) => ({
            id: c.id,
            postId: c.postId,
            author: authors.get(c.authorId)!,
            body: c.body,
            createdAt: c.createdAt.toISOString(),
            canDelete: viewer === c.authorId || viewer === post.authorId,
          })),
          nextCursor: p.nextCursor,
        };
      },
    );

    app.post(
      "/posts/:id/comments",
      {
        config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
        schema: {
          tags: ["comments"],
          params: PostParams,
          body: CreateCommentInput,
          response: { 201: Comment },
        },
      },
      async (req, reply) => {
        const me = requireUser(req);
        const id = newId();
        const { row, events } = await ctx.db.transaction(async (tx) => {
          const [post] = await tx
            .update(posts)
            .set({ commentCount: sql`${posts.commentCount} + 1` })
            .where(eq(posts.id, req.params.id))
            .returning({ authorId: posts.authorId });
          if (!post) throw notFound("Post");
          const [row] = await tx
            .insert(comments)
            .values({ id, postId: req.params.id, authorId: me.id, body: req.body.body })
            .returning();
          const commented = await recordNotifications(tx, {
            type: "comment",
            actorId: me.id,
            recipientIds: [post.authorId],
            postId: req.params.id,
            commentId: id,
          });
          const mentionIds = (await resolveMentions(tx, extractMentions(req.body.body))).filter(
            (uid) => uid !== post.authorId, // already told about the comment
          );
          const mentioned = await recordNotifications(tx, {
            type: "mention",
            actorId: me.id,
            recipientIds: mentionIds,
            postId: req.params.id,
            commentId: id,
          });
          return {
            row: { ...row!, postAuthorId: post.authorId },
            events: { commented, mentioned },
          };
        });
        await publish(events.commented, "comment", req.params.id);
        await publish(events.mentioned, "mention", req.params.id);
        const author = (await loadUserSummaries(ctx.db, ctx.storage, [me.id])).get(me.id)!;
        return reply.code(201).send({
          id: row.id,
          postId: row.postId,
          author,
          body: row.body,
          createdAt: row.createdAt.toISOString(),
          canDelete: true,
        });
      },
    );

    app.delete(
      "/comments/:id",
      {
        schema: {
          tags: ["comments"],
          params: z.object({ id: z.uuid() }),
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        const me = requireUser(req);
        await ctx.db.transaction(async (tx) => {
          const [c] = await tx
            .select({
              id: comments.id,
              authorId: comments.authorId,
              postId: comments.postId,
              postAuthorId: posts.authorId,
            })
            .from(comments)
            .innerJoin(posts, eq(posts.id, comments.postId))
            .where(eq(comments.id, req.params.id))
            .for("update");
          if (!c) throw notFound("Comment");
          // The commenter or the post's author may remove a comment.
          if (c.authorId !== me.id && c.postAuthorId !== me.id) throw forbidden();
          await tx.delete(comments).where(inArray(comments.id, [c.id]));
          await tx
            .update(posts)
            .set({ commentCount: sql`${posts.commentCount} - 1` })
            .where(eq(posts.id, c.postId));
        });
        return reply.code(204).send(null);
      },
    );
  };
