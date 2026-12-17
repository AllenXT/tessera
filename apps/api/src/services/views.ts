// Turns rows into API DTOs. Lists are hydrated with a fixed number of
// batched queries (authors, media, my likes, my saves) instead of one query
// per post, avoiding the N+1 problem.
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Media, Post, UserSummary } from "@tessera/shared";
import type { Db } from "../db/client.js";
import { likes, media, posts, saves, users } from "../db/schema.js";
import type { Storage } from "../lib/storage.js";

type MediaRow = typeof media.$inferSelect;
type PostRow = typeof posts.$inferSelect;

export function mediaDto(m: MediaRow, storage: Storage): Media {
  const ready = m.status === "ready";
  return {
    id: m.id,
    kind: m.kind,
    status: m.status,
    url: ready && m.variants.full ? storage.publicUrl(m.variants.full) : null,
    thumbUrl: ready && m.variants.thumb ? storage.publicUrl(m.variants.thumb) : null,
    width: m.width,
    height: m.height,
    blurhash: m.blurhash,
  };
}

/** Columns needed for a UserSummary; join `avatar` (an alias of media) to use it. */
export const userSummaryColumns = {
  id: users.id,
  username: users.username,
  displayName: users.displayName,
  avatarVariants: media.variants,
  avatarStatus: media.status,
};

type UserSummaryRow = {
  id: string;
  username: string;
  displayName: string;
  avatarVariants: MediaRow["variants"] | null;
  avatarStatus: MediaRow["status"] | null;
};

export function userSummaryDto(r: UserSummaryRow, storage: Storage): UserSummary {
  const thumb = r.avatarStatus === "ready" ? r.avatarVariants?.thumb : undefined;
  return {
    id: r.id,
    username: r.username,
    displayName: r.displayName,
    avatarUrl: thumb ? storage.publicUrl(thumb) : null,
  };
}

export async function loadUserSummaries(
  db: Db,
  storage: Storage,
  ids: string[],
): Promise<Map<string, UserSummary>> {
  const out = new Map<string, UserSummary>();
  if (ids.length === 0) return out;
  const rows = await db
    .select(userSummaryColumns)
    .from(users)
    .leftJoin(media, eq(media.id, users.avatarMediaId))
    .where(inArray(users.id, [...new Set(ids)]));
  for (const r of rows) out.set(r.id, userSummaryDto(r, storage));
  return out;
}

export async function hydratePosts(
  db: Db,
  storage: Storage,
  rows: PostRow[],
  viewerId: string | null,
): Promise<Post[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((p) => p.id);

  const [authors, mediaRows, liked, saved] = await Promise.all([
    loadUserSummaries(
      db,
      storage,
      rows.map((p) => p.authorId),
    ),
    db.select().from(media).where(inArray(media.postId, ids)).orderBy(asc(media.position)),
    viewerId
      ? db
          .select({ postId: likes.postId })
          .from(likes)
          .where(and(eq(likes.userId, viewerId), inArray(likes.postId, ids)))
      : Promise.resolve([]),
    viewerId
      ? db
          .select({ postId: saves.postId })
          .from(saves)
          .where(and(eq(saves.userId, viewerId), inArray(saves.postId, ids)))
      : Promise.resolve([]),
  ]);

  const mediaByPost = new Map<string, Media[]>();
  for (const m of mediaRows) {
    const list = mediaByPost.get(m.postId!) ?? [];
    list.push(mediaDto(m, storage));
    mediaByPost.set(m.postId!, list);
  }
  const likedSet = new Set(liked.map((l) => l.postId));
  const savedSet = new Set(saved.map((s) => s.postId));

  return rows.map((p) => ({
    id: p.id,
    author: authors.get(p.authorId)!,
    caption: p.caption,
    media: mediaByPost.get(p.id) ?? [],
    likeCount: p.likeCount,
    commentCount: p.commentCount,
    likedByMe: likedSet.has(p.id),
    savedByMe: savedSet.has(p.id),
    createdAt: p.createdAt.toISOString(),
  }));
}

/** Fetch limit+1 rows to know whether another page exists. */
export function toPage<T extends { id: string }>(items: T[], limit: number) {
  const hasMore = items.length > limit;
  const pageItems = hasMore ? items.slice(0, limit) : items;
  return { items: pageItems, nextCursor: hasMore ? pageItems[pageItems.length - 1]!.id : null };
}
