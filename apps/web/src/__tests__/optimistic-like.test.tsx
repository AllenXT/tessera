import { QueryClient, QueryClientProvider, type InfiniteData } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Page, Post } from "@tessera/shared";
import { keys, useToggleLike } from "@/lib/queries";

const post: Post = {
  id: "01900000-0000-7000-8000-000000000001",
  author: {
    id: "01900000-0000-7000-8000-0000000000aa",
    username: "maya",
    displayName: "Maya",
    avatarUrl: null,
  },
  caption: "",
  media: [],
  likeCount: 10,
  commentCount: 0,
  likedByMe: false,
  savedByMe: false,
  createdAt: new Date().toISOString(),
};

function setup() {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  // The same post cached in two places: the feed and its detail view.
  qc.setQueryData<InfiniteData<Page<Post>>>(keys.feed, {
    pages: [{ items: [post], nextCursor: null }],
    pageParams: [undefined],
  });
  qc.setQueryData<Post>(keys.post(post.id), post);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useToggleLike(), { wrapper });
  const feedPost = () => qc.getQueryData<InfiniteData<Page<Post>>>(keys.feed)!.pages[0]!.items[0]!;
  return { qc, result, feedPost, detail: () => qc.getQueryData<Post>(keys.post(post.id))! };
}

afterEach(() => vi.unstubAllGlobals());

describe("optimistic likes", () => {
  it("updates every cached copy immediately, then reconciles with the server", async () => {
    let resolve!: (r: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>((r) => (resolve = r))),
    );
    const { result, feedPost, detail } = setup();

    act(() => result.current.mutate({ id: post.id, like: true }));
    await waitFor(() => expect(feedPost()).toMatchObject({ likedByMe: true, likeCount: 11 }));
    expect(detail()).toMatchObject({ likedByMe: true, likeCount: 11 });

    // Someone else liked it meanwhile: the server's count wins.
    resolve(new Response(JSON.stringify({ likeCount: 12, likedByMe: true }), { status: 200 }));
    await waitFor(() => expect(feedPost().likeCount).toBe(12));
  });

  it("rolls back when the request fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: "internal", message: "boom" }), { status: 500 }),
      ),
    );
    const { result, feedPost, detail } = setup();
    act(() => result.current.mutate({ id: post.id, like: true }));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(feedPost()).toMatchObject({ likedByMe: false, likeCount: 10 });
    expect(detail()).toMatchObject({ likedByMe: false, likeCount: 10 });
  });
});
