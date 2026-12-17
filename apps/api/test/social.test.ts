import { describe, expect, it } from "vitest";
import type { Notification, Page, Post, Profile, SearchResult, UserSummary } from "@tessera/shared";
import { createPost, signUp, useHarness } from "./harness.js";

const h = useHarness();

describe("follow graph", () => {
  it("follows idempotently and keeps counters exact", async () => {
    const a = await signUp(h);
    const b = await signUp(h);
    await Promise.all([1, 2, 3].map(() => a.put(`/api/users/${b.me.username}/follow`)));
    let pb = await a.get<Profile>(`/api/users/${b.me.username}`);
    expect(pb.body).toMatchObject({ followerCount: 1, isFollowing: true, isMe: false });
    expect((await a.get<Profile>(`/api/users/${a.me.username}`)).body).toMatchObject({
      followingCount: 1,
      isMe: true,
    });

    const followers = await a.get<Page<UserSummary>>(`/api/users/${b.me.username}/followers`);
    expect(followers.body.items.map((u) => u.username)).toEqual([a.me.username]);

    await a.del(`/api/users/${b.me.username}/follow`);
    await a.del(`/api/users/${b.me.username}/follow`);
    pb = await a.get<Profile>(`/api/users/${b.me.username}`);
    expect(pb.body).toMatchObject({ followerCount: 0, isFollowing: false });
    expect((await a.put(`/api/users/${a.me.username}/follow`)).status).toBe(400);
  });
});

describe("feeds", () => {
  it("home feed shows me and people I follow, newest first", async () => {
    const me = await signUp(h);
    const friend = await signUp(h);
    const stranger = await signUp(h);
    await me.put(`/api/users/${friend.me.username}/follow`);
    const p1 = await createPost(friend, "friend 1");
    await createPost(stranger, "stranger");
    const p2 = await createPost(me, "mine");
    const p3 = await createPost(friend, "friend 2");

    const feed = await me.get<Page<Post>>("/api/feed");
    expect(feed.body.items.map((p) => p.id)).toEqual([p3.id, p2.id, p1.id]);
  });

  it("cursor pagination never repeats or skips, even when new posts arrive", async () => {
    const a = await signUp(h);
    const created: string[] = [];
    for (let i = 0; i < 7; i++) created.push((await createPost(a, `post ${i}`)).id);

    const page1 = await a.get<Page<Post>>("/api/feed?limit=3");
    expect(page1.body.items.map((p) => p.id)).toEqual(created.slice(4).reverse());

    // A new post lands between page loads: offset paging would now repeat an item.
    await createPost(a, "late arrival");

    const page2 = await a.get<Page<Post>>(`/api/feed?limit=3&cursor=${page1.body.nextCursor}`);
    const page3 = await a.get<Page<Post>>(`/api/feed?limit=3&cursor=${page2.body.nextCursor}`);
    expect(page2.body.items.map((p) => p.id)).toEqual(created.slice(1, 4).reverse());
    expect(page3.body.items.map((p) => p.id)).toEqual([created[0]]);
    expect(page3.body.nextCursor).toBeNull();
  });

  it("explore shows everyone; profile grids show one user", async () => {
    const a = await signUp(h);
    const b = await signUp(h);
    const pa = await createPost(a);
    const pb = await createPost(b);
    const explore = await a.get<Page<Post>>("/api/explore?limit=50");
    const ids = explore.body.items.map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining([pa.id, pb.id]));
    const grid = await a.get<Page<Post>>(`/api/users/${b.me.username}/posts`);
    expect(grid.body.items.map((p) => p.id)).toEqual([pb.id]);
  });
});

describe("search", () => {
  it("finds users by name fragments and hashtags, best match first", async () => {
    const a = await signUp(h, "sunny_day");
    await signUp(h, "rainy_sunny_fan");
    await a.patch("/api/me", { displayName: "Sunny Day Photography" });
    await createPost(a, "#sunnyvale #sun");

    const r = await a.get<SearchResult>("/api/search?q=sunny");
    expect(r.body.users.map((u) => u.username)).toEqual(["sunny_day", "rainy_sunny_fan"]);
    expect(r.body.tags.map((t) => t.tag)).toContain("sunnyvale");

    const tagsOnly = await a.get<SearchResult>("/api/search?q=%23sun");
    expect(tagsOnly.body.users).toEqual([]);
    expect(tagsOnly.body.tags[0]).toEqual({ tag: "sun", postCount: 1 });

    // LIKE wildcards in user input are escaped, not interpreted.
    expect((await a.get<SearchResult>("/api/search?q=%25")).body.users).toEqual([]);
  });
});

describe("notifications", () => {
  it("records likes, comments and follows, never for your own actions", async () => {
    const author = await signUp(h);
    const fan = await signUp(h);
    const post = await createPost(author);
    await fan.put(`/api/posts/${post.id}/like`);
    await fan.post(`/api/posts/${post.id}/comments`, { body: "nice shot" });
    await fan.put(`/api/users/${author.me.username}/follow`);
    await author.put(`/api/posts/${post.id}/like`); // own like: no notification

    const unread = await author.get<{ count: number }>("/api/notifications/unread-count");
    expect(unread.body.count).toBe(3);
    const list = await author.get<Page<Notification>>("/api/notifications");
    expect(list.body.items.map((n) => n.type)).toEqual(["follow", "comment", "like"]);
    expect(list.body.items[1]).toMatchObject({ commentBody: "nice shot", postId: post.id });

    await author.post("/api/notifications/read");
    expect(
      (await author.get<{ count: number }>("/api/notifications/unread-count")).body.count,
    ).toBe(0);
  });

  it("pushes events in real time over Server-Sent Events", async () => {
    const author = await signUp(h);
    const fan = await signUp(h);
    const post = await createPost(author);

    const address = await h.app.listen({ port: 0, host: "127.0.0.1" });
    const ac = new AbortController();
    const res = await fetch(`${address}/api/notifications/stream`, {
      headers: { cookie: author.cookie },
      signal: ac.signal,
    });
    expect(res.headers.get("content-type")).toBe("text/event-stream");
    const reader = res.body!.getReader();
    const received = (async () => {
      let text = "";
      while (!text.includes("event: notification")) {
        const { value, done } = await reader.read();
        if (done) break;
        text += new TextDecoder().decode(value);
      }
      return text;
    })();

    await new Promise((r) => setTimeout(r, 100)); // let the subscription register
    await fan.put(`/api/posts/${post.id}/like`);
    const text = await received;
    ac.abort();
    expect(text).toContain('"type":"like"');
  });
});
