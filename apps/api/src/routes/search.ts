import { desc, eq, ilike, or, sql } from "drizzle-orm";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { SearchResult } from "@tessera/shared";
import type { Ctx } from "../app.js";
import { hashtags, media, postHashtags, users } from "../db/schema.js";
import { userSummaryColumns, userSummaryDto } from "../services/views.js";

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Search users (username / display name) and hashtags. Substring matches use
 * pg_trgm GIN indexes, and results are ranked by trigram similarity so
 * "alice" beats "malice_fan" for the query "alice".
 */
export const searchRoutes =
  (ctx: Ctx): FastifyPluginAsyncZod =>
  async (app) => {
    app.get(
      "/search",
      {
        schema: {
          tags: ["search"],
          querystring: z.object({ q: z.string().trim().min(1).max(64) }),
          response: { 200: SearchResult },
        },
      },
      async (req) => {
        const raw = req.query.q.toLowerCase();
        const q = raw.replace(/^[#@]/, "");
        if (!q) return { users: [], tags: [] };
        const pattern = `%${escapeLike(q)}%`;

        const [userRows, tagRows] = await Promise.all([
          raw.startsWith("#")
            ? Promise.resolve([])
            : ctx.db
                .select(userSummaryColumns)
                .from(users)
                .leftJoin(media, eq(media.id, users.avatarMediaId))
                .where(
                  or(
                    ilike(users.username, pattern),
                    sql`lower(${users.displayName}) like ${pattern}`,
                  ),
                )
                .orderBy(
                  desc(
                    sql`greatest(similarity(${users.username}, ${q}), similarity(lower(${users.displayName}), ${q}))`,
                  ),
                  users.username,
                )
                .limit(10),
          raw.startsWith("@")
            ? Promise.resolve([])
            : ctx.db
                .select({
                  tag: hashtags.tag,
                  postCount: sql<number>`count(${postHashtags.postId})::int`,
                })
                .from(hashtags)
                .innerJoin(postHashtags, eq(postHashtags.hashtagId, hashtags.id))
                .where(ilike(hashtags.tag, pattern))
                .groupBy(hashtags.id)
                .orderBy(
                  desc(sql`similarity(${hashtags.tag}, ${q})`),
                  desc(sql`count(${postHashtags.postId})`),
                )
                .limit(10),
        ]);
        return { users: userRows.map((r) => userSummaryDto(r, ctx.storage)), tags: tagRows };
      },
    );
  };
