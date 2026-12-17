import { and, desc, eq, lt, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  CursorQuery,
  Me,
  page,
  Post,
  Profile,
  UpdateProfileInput,
  UserSummary,
  Username,
} from "@tessera/shared";
import { requireUser, type Ctx } from "../app.js";
import { follows, media, posts, saves, users } from "../db/schema.js";
import { badRequest, notFound } from "../lib/errors.js";
import { makePublisher, recordNotifications } from "../services/notify.js";
import {
  hydratePosts,
  loadUserSummaries,
  toPage,
  userSummaryColumns,
  userSummaryDto,
} from "../services/views.js";

const UsernameParams = z.object({ username: Username });

export const userRoutes =
  (ctx: Ctx): FastifyPluginAsyncZod =>
  async (app) => {
    const publish = makePublisher(ctx.bus, app.log);

    const findUser = async (username: string) => {
      const [u] = await ctx.db.select().from(users).where(eq(users.username, username)).limit(1);
      if (!u) throw notFound("User");
      return u;
    };

    app.get(
      "/users/:username",
      { schema: { tags: ["users"], params: UsernameParams, response: { 200: Profile } } },
      async (req) => {
        const [row] = await ctx.db
          .select({
            ...userSummaryColumns,
            bio: users.bio,
            postCount: users.postCount,
            followerCount: users.followerCount,
            followingCount: users.followingCount,
          })
          .from(users)
          .leftJoin(media, eq(media.id, users.avatarMediaId))
          .where(eq(users.username, req.params.username));
        if (!row) throw notFound("User");
        const viewer = req.user?.id;
        const isFollowing = viewer
          ? (
              await ctx.db
                .select({ x: sql`1` })
                .from(follows)
                .where(and(eq(follows.followerId, viewer), eq(follows.followeeId, row.id)))
            ).length > 0
          : false;
        return {
          ...userSummaryDto(row, ctx.storage),
          bio: row.bio,
          postCount: row.postCount,
          followerCount: row.followerCount,
          followingCount: row.followingCount,
          isMe: viewer === row.id,
          isFollowing,
        };
      },
    );

    app.patch(
      "/me",
      { schema: { tags: ["users"], body: UpdateProfileInput, response: { 200: Me } } },
      async (req) => {
        const me = requireUser(req);
        const { displayName, bio, avatarMediaId } = req.body;
        if (avatarMediaId) {
          const [m] = await ctx.db.select().from(media).where(eq(media.id, avatarMediaId));
          if (
            !m ||
            m.ownerId !== me.id ||
            m.kind !== "image" ||
            m.status === "pending" ||
            m.status === "failed"
          ) {
            throw badRequest("Avatar must be one of your uploaded images");
          }
        }
        await ctx.db
          .update(users)
          .set({
            ...(displayName !== undefined && { displayName }),
            ...(bio !== undefined && { bio }),
            ...(avatarMediaId !== undefined && { avatarMediaId }),
          })
          .where(eq(users.id, me.id));
        const [row] = await ctx.db
          .select({ ...userSummaryColumns, email: users.email, bio: users.bio })
          .from(users)
          .leftJoin(media, eq(media.id, users.avatarMediaId))
          .where(eq(users.id, me.id));
        return { ...userSummaryDto(row!, ctx.storage), email: row!.email, bio: row!.bio };
      },
    );

    app.get(
      "/users/:username/posts",
      {
        schema: {
          tags: ["users"],
          params: UsernameParams,
          querystring: CursorQuery,
          response: { 200: page(Post) },
        },
      },
      async (req) => {
        const u = await findUser(req.params.username);
        const { cursor, limit } = req.query;
        const rows = await ctx.db
          .select()
          .from(posts)
          .where(and(eq(posts.authorId, u.id), cursor ? lt(posts.id, cursor) : undefined))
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
      "/me/saved",
      { schema: { tags: ["users"], querystring: CursorQuery, response: { 200: page(Post) } } },
      async (req) => {
        const me = requireUser(req);
        const { cursor, limit } = req.query;
        const rows = await ctx.db
          .select({ saveId: saves.id, post: posts })
          .from(saves)
          .innerJoin(posts, eq(posts.id, saves.postId))
          .where(and(eq(saves.userId, me.id), cursor ? lt(saves.id, cursor) : undefined))
          .orderBy(desc(saves.id))
          .limit(limit + 1);
        const p = toPage(
          rows.map((r) => ({ ...r, id: r.saveId })),
          limit,
        );
        return {
          items: await hydratePosts(
            ctx.db,
            ctx.storage,
            p.items.map((r) => r.post),
            me.id,
          ),
          nextCursor: p.nextCursor,
        };
      },
    );

    app.put(
      "/users/:username/follow",
      { schema: { tags: ["users"], params: UsernameParams, response: { 204: z.null() } } },
      async (req, reply) => {
        const me = requireUser(req);
        const target = await findUser(req.params.username);
        if (target.id === me.id) throw badRequest("You cannot follow yourself");
        const notified = await ctx.db.transaction(async (tx) => {
          const inserted = await tx
            .insert(follows)
            .values({ followerId: me.id, followeeId: target.id })
            .onConflictDoNothing()
            .returning();
          if (inserted.length === 0) return []; // already following: idempotent
          await tx
            .update(users)
            .set({ followingCount: sql`${users.followingCount} + 1` })
            .where(eq(users.id, me.id));
          await tx
            .update(users)
            .set({ followerCount: sql`${users.followerCount} + 1` })
            .where(eq(users.id, target.id));
          return recordNotifications(tx, {
            type: "follow",
            actorId: me.id,
            recipientIds: [target.id],
          });
        });
        await publish(notified, "follow");
        return reply.code(204).send(null);
      },
    );

    app.delete(
      "/users/:username/follow",
      { schema: { tags: ["users"], params: UsernameParams, response: { 204: z.null() } } },
      async (req, reply) => {
        const me = requireUser(req);
        const target = await findUser(req.params.username);
        await ctx.db.transaction(async (tx) => {
          const deleted = await tx
            .delete(follows)
            .where(and(eq(follows.followerId, me.id), eq(follows.followeeId, target.id)))
            .returning();
          if (deleted.length === 0) return;
          await tx
            .update(users)
            .set({ followingCount: sql`${users.followingCount} - 1` })
            .where(eq(users.id, me.id));
          await tx
            .update(users)
            .set({ followerCount: sql`${users.followerCount} - 1` })
            .where(eq(users.id, target.id));
        });
        return reply.code(204).send(null);
      },
    );

    const FollowList = z.object({ items: z.array(UserSummary), nextCursor: z.string().nullable() });
    const followList = (direction: "followers" | "following") =>
      app.get(
        `/users/:username/${direction}`,
        {
          schema: {
            tags: ["users"],
            params: UsernameParams,
            querystring: CursorQuery,
            response: { 200: FollowList },
          },
        },
        async (req) => {
          const u = await findUser(req.params.username);
          const { cursor, limit } = req.query;
          const [mine, theirs] =
            direction === "followers"
              ? [follows.followeeId, follows.followerId]
              : [follows.followerId, follows.followeeId];
          const rows = await ctx.db
            .select({ id: theirs })
            .from(follows)
            .where(and(eq(mine, u.id), cursor ? lt(theirs, cursor) : undefined))
            .orderBy(desc(theirs))
            .limit(limit + 1);
          const p = toPage(rows, limit);
          const summaries = await loadUserSummaries(
            ctx.db,
            ctx.storage,
            p.items.map((r) => r.id),
          );
          return { items: p.items.map((r) => summaries.get(r.id)!), nextCursor: p.nextCursor };
        },
      );
    followList("followers");
    followList("following");
  };
