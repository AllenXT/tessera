# Feed design: fan-out on read vs. fan-out on write

The home feed shows the newest posts from everyone a user follows. There are
two classic ways to build it.

## What Tessera does today: fan-out on read

At request time, one query merges the followees' posts:

```sql
SELECT * FROM posts
WHERE (author_id = $me OR author_id IN (SELECT followee_id FROM follows WHERE follower_id = $me))
  AND id < $cursor            -- UUIDv7: time-ordered, so this is "older than the last item"
ORDER BY id DESC
LIMIT 13;                     -- page size + 1, to know whether there is a next page
```

The `posts(author_id, id DESC)` index lets Postgres walk each followee's newest
posts and merge them, so the cost grows with **the number of people I follow**,
not with the size of the table.

|           |                                                                     |
| --------- | ------------------------------------------------------------------- |
| Writes    | One row per post. Posting is O(1) no matter how many followers.     |
| Reads     | One indexed query per page; work grows with followees.              |
| Freshness | Always current: follows, unfollows and deletions apply immediately. |
| Storage   | Nothing extra.                                                      |

## The alternative: fan-out on write

When someone posts, push the post id into a precomputed timeline for each of
their followers, e.g. a capped Redis sorted set `timeline:{userId}` scored by
time. Reading a feed becomes `ZREVRANGEBYSCORE` plus hydrating the ids.

|           |                                                                         |
| --------- | ----------------------------------------------------------------------- |
| Writes    | O(followers) per post, done by a background job.                        |
| Reads     | Very cheap and constant-time.                                           |
| Freshness | Eventually consistent; unfollows and deletions must also be fanned out. |
| Storage   | One entry per (follower, post), capped per user.                        |

## When to switch, and the hybrid

Fan-out on read is the right default until feed reads dominate the load and
users follow many accounts. At that point most large networks use a **hybrid**:

- fan out on write for normal accounts (cheap: few followers);
- **skip** fan-out for celebrity accounts with millions of followers (one post
  would otherwise mean millions of writes) and merge their recent posts in at
  read time;
- rebuild timelines for inactive users lazily when they come back.

Tessera's pieces are already in place for this: the BullMQ worker can run the
fan-out job, Redis can hold the timelines, and the read path (cursor
pagination over time-ordered ids, then `hydratePosts`) stays the same.

## Why cursor pagination

`OFFSET 20` breaks on a live feed: when a new post arrives between page loads,
every item shifts by one and the user sees a duplicate (or, after a deletion,
misses one). A cursor (`id < last id seen`) is stable under inserts and
deletions and stays fast on deep pages, because it seeks with the index instead
of counting and skipping rows. The `cursor pagination never repeats or skips`
test in `apps/api/test/social.test.ts` inserts a post between pages to prove it.
