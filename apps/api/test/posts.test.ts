import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import type { Comment, Notification, Page, Post } from "@tessera/shared";
import { createPost, makeJpeg, signUp, upload, useHarness, waitForMedia } from "./harness.js";

const h = useHarness();
beforeAll(() => {
  h.startWorker();
});

const hasFfmpeg = (() => {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

describe("media pipeline", () => {
  it("makes webp renditions and a blurhash, and strips EXIF location", async () => {
    const c = await signUp(h);
    const id = await upload(c, await makeJpeg({ width: 2400, height: 1600, gps: true }));
    const m = await waitForMedia(c, id);
    expect(m).toMatchObject({ status: "ready", kind: "image", width: 1080, height: 720 });
    expect(m.blurhash).toMatch(/^[0-9A-Za-z#$%*+,\-.:;=?@[\]^_{|}~]{6,}$/);

    const full = Buffer.from(await (await fetch(m.url!)).arrayBuffer());
    const meta = await sharp(full).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();
    const thumb = await sharp(
      Buffer.from(await (await fetch(m.thumbUrl!)).arrayBuffer()),
    ).metadata();
    expect([thumb.width, thumb.height]).toEqual([480, 480]);
  });

  it("refuses to complete an upload that never reached storage", async () => {
    const c = await signUp(h);
    const p = await c.post<{ mediaId: string }>("/api/uploads", {
      contentType: "image/png",
      size: 10,
    });
    expect((await c.post(`/api/uploads/${p.body.mediaId}/complete`)).status).toBe(409);
  });

  it("rejects unsupported types and oversized files before issuing a URL", async () => {
    const c = await signUp(h);
    expect(
      (await c.post("/api/uploads", { contentType: "application/zip", size: 10 })).status,
    ).toBe(400);
    expect(
      (await c.post("/api/uploads", { contentType: "image/jpeg", size: 50 * 1024 * 1024 })).status,
    ).toBe(400);
  });

  it.skipIf(!hasFfmpeg)("transcodes video to mp4 with a poster frame", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "vid-"));
    const file = path.join(dir, "clip.webm");
    execFileSync(
      "ffmpeg",
      ["-f", "lavfi", "-i", "testsrc=duration=2:size=320x240:rate=15", "-c:v", "libvpx", file],
      {
        stdio: "ignore",
      },
    );
    const c = await signUp(h);
    const id = await upload(c, readFileSync(file), "video/webm");
    const m = await waitForMedia(c, id, 60_000);
    expect(m).toMatchObject({ status: "ready", kind: "video", width: 320, height: 240 });
    expect(m.url).toMatch(/video\.mp4$/);
    expect((await fetch(m.url!)).headers.get("content-type")).toBe("video/mp4");
  });
});

describe("posts", () => {
  it("creates a multi-image post in order, owned media only", async () => {
    const a = await signUp(h);
    const b = await signUp(h);
    const ids = [
      await upload(a, await makeJpeg()),
      await upload(a, await makeJpeg({ width: 300 })),
    ];
    const r = await a.post<Post>("/api/posts", { caption: "two #Shots", mediaIds: ids });
    expect(r.status).toBe(201);
    expect(r.body.media.map((m) => m.id)).toEqual(ids);
    expect(r.body.author.username).toBe(a.me.username);

    // Someone else's upload, or one already used, cannot be attached.
    const stolen = await b.post("/api/posts", { mediaIds: [ids[0]] });
    expect(stolen.status).toBe(400);
    const reused = await a.post("/api/posts", { mediaIds: [ids[1]] });
    expect(reused.status).toBe(400);

    const profile = await b.get<{ postCount: number }>(`/api/users/${a.me.username}`);
    expect(profile.body.postCount).toBe(1);
  });

  it("only lets the author delete a post, and cleans up its objects", async () => {
    const a = await signUp(h);
    const b = await signUp(h);
    const post = await createPost(a, "", true);
    const before = await a.get<Post>(`/api/posts/${post.id}`);
    const thumbUrl = before.body.media[0]!.thumbUrl!;
    expect((await fetch(thumbUrl)).status).toBe(200);

    expect((await b.del(`/api/posts/${post.id}`)).status).toBe(403);
    expect((await a.del(`/api/posts/${post.id}`)).status).toBe(204);
    expect((await a.get(`/api/posts/${post.id}`)).status).toBe(404);

    // Objects are deleted by the background worker.
    let status = 200;
    for (let i = 0; i < 50 && status === 200; i++) {
      await new Promise((r) => setTimeout(r, 100));
      status = (await fetch(thumbUrl)).status;
    }
    expect(status).not.toBe(200);
  });

  it("counts likes exactly once per user, even under concurrent requests", async () => {
    const author = await signUp(h);
    const post = await createPost(author);
    const fans = await Promise.all(Array.from({ length: 5 }, () => signUp(h)));

    // Each fan double-taps 4 times at once.
    await Promise.all(
      fans.flatMap((f) => Array.from({ length: 4 }, () => f.put(`/api/posts/${post.id}/like`))),
    );
    const p = await author.get<Post>(`/api/posts/${post.id}`);
    expect(p.body.likeCount).toBe(5);

    const un = await fans[0]!.del<{ likeCount: number; likedByMe: boolean }>(
      `/api/posts/${post.id}/like`,
    );
    expect(un.body).toEqual({ likeCount: 4, likedByMe: false });
    expect((await fans[0]!.get<Post>(`/api/posts/${post.id}`)).body.likedByMe).toBe(false);
    expect((await fans[1]!.get<Post>(`/api/posts/${post.id}`)).body.likedByMe).toBe(true);
  });

  it("saves posts into a private saved list", async () => {
    const a = await signUp(h);
    const p1 = await createPost(a);
    const p2 = await createPost(a);
    await a.put(`/api/posts/${p1.id}/save`);
    await a.put(`/api/posts/${p2.id}/save`);
    await a.del(`/api/posts/${p1.id}/save`);
    const saved = await a.get<Page<Post>>("/api/me/saved");
    expect(saved.body.items.map((p) => p.id)).toEqual([p2.id]);
    expect(saved.body.items[0]!.savedByMe).toBe(true);
  });
});

describe("comments", () => {
  it("adds, lists oldest-first, and lets commenter or post author delete", async () => {
    const author = await signUp(h);
    const c1 = await signUp(h);
    const c2 = await signUp(h);
    const post = await createPost(author);

    const first = await c1.post<Comment>(`/api/posts/${post.id}/comments`, { body: "first!" });
    const second = await c2.post<Comment>(`/api/posts/${post.id}/comments`, { body: "second" });
    expect(first.status).toBe(201);

    const list = await c1.get<Page<Comment>>(`/api/posts/${post.id}/comments`);
    expect(list.body.items.map((c) => c.body)).toEqual(["first!", "second"]);
    expect(list.body.items.map((c) => c.canDelete)).toEqual([true, false]);

    expect((await c1.del(`/api/comments/${second.body.id}`)).status).toBe(403);
    expect((await author.del(`/api/comments/${second.body.id}`)).status).toBe(204);
    expect((await c1.del(`/api/comments/${first.body.id}`)).status).toBe(204);
    expect((await author.get<Post>(`/api/posts/${post.id}`)).body.commentCount).toBe(0);
  });
});

describe("hashtags and mentions", () => {
  it("indexes hashtags and notifies mentioned users", async () => {
    const a = await signUp(h);
    const friend = await signUp(h);
    await createPost(a, `Golden hour #Sunset with @${friend.me.username} #sunset`);
    await createPost(a, "#sunset again");

    const tag = await a.get<Page<Post> & { postCount: number }>("/api/tags/sunset/posts");
    expect(tag.body.postCount).toBe(2);
    expect(tag.body.items).toHaveLength(2);

    const notes = await friend.get<Page<Notification>>("/api/notifications");
    expect(notes.body.items).toHaveLength(1);
    expect(notes.body.items[0]).toMatchObject({
      type: "mention",
      actor: { username: a.me.username },
    });
  });
});
