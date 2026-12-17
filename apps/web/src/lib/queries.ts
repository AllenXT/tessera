import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";
import type { Page, Post, Profile } from "@tessera/shared";
import { api, ApiError, type PageParam } from "./api";

// Every list of posts lives under the "posts" key prefix, so one helper can
// patch a post wherever it is cached (feed, explore, profile, tag, saved).
export const keys = {
  me: ["me"] as const,
  posts: ["posts"] as const,
  feed: ["posts", "feed"] as const,
  explore: ["posts", "explore"] as const,
  userPosts: (u: string) => ["posts", "user", u] as const,
  saved: ["posts", "saved"] as const,
  tag: (t: string) => ["posts", "tag", t] as const,
  post: (id: string) => ["post", id] as const,
  profile: (u: string) => ["profile", u] as const,
  comments: (id: string) => ["comments", id] as const,
  notifications: ["notifications"] as const,
  unread: ["unread"] as const,
  search: (q: string) => ["search", q] as const,
  follows: (u: string, dir: string) => ["follows", u, dir] as const,
};

export const nextPage = <T>(last: Page<T>) => last.nextCursor ?? undefined;

export function useMe() {
  return useQuery({
    queryKey: keys.me,
    queryFn: async () => {
      try {
        return await api.me();
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 5 * 60_000,
  });
}

export function usePostList<K extends readonly unknown[]>(
  key: K,
  fetchPage: (c: PageParam) => Promise<Page<Post>>,
) {
  return useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) => fetchPage(pageParam),
    initialPageParam: undefined as PageParam,
    getNextPageParam: nextPage,
  });
}

/** Applies fn to a post in every cache that holds it. */
export function patchPost(qc: QueryClient, id: string, fn: (p: Post) => Post) {
  qc.setQueriesData<InfiniteData<Page<Post>>>({ queryKey: keys.posts }, (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((pg) => ({
            ...pg,
            items: pg.items.map((p) => (p.id === id ? fn(p) : p)),
          })),
        }
      : data,
  );
  qc.setQueryData<Post>(keys.post(id), (p) => (p ? fn(p) : p));
}

function removePost(qc: QueryClient, id: string) {
  qc.setQueriesData<InfiniteData<Page<Post>>>({ queryKey: keys.posts }, (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((pg) => ({ ...pg, items: pg.items.filter((p) => p.id !== id) })),
        }
      : data,
  );
  qc.removeQueries({ queryKey: keys.post(id) });
}

/**
 * Optimistic like: the heart fills instantly, the request runs in the
 * background, and the previous state is restored if it fails.
 */
export function useToggleLike() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: { id: string; like: boolean }) => (p.like ? api.like(p.id) : api.unlike(p.id)),
    onMutate: async ({ id, like }) => {
      await qc.cancelQueries({ queryKey: keys.posts });
      let before: Post | undefined;
      patchPost(qc, id, (p) => {
        before ??= p;
        if (p.likedByMe === like) return p;
        return { ...p, likedByMe: like, likeCount: p.likeCount + (like ? 1 : -1) };
      });
      return { before };
    },
    onError: (_e, { id }, ctx) => {
      if (ctx?.before) patchPost(qc, id, () => ctx.before!);
    },
    // Reconcile with the server's authoritative count.
    onSuccess: (r, { id }) => patchPost(qc, id, (p) => ({ ...p, likeCount: r.likeCount })),
  });
}

export function useToggleSave() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: { id: string; save: boolean }) => (p.save ? api.save(p.id) : api.unsave(p.id)),
    onMutate: ({ id, save }) => patchPost(qc, id, (p) => ({ ...p, savedByMe: save })),
    onError: (_e, { id, save }) => patchPost(qc, id, (p) => ({ ...p, savedByMe: !save })),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.saved }),
  });
}

export function useDeletePost() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deletePost(id),
    onSuccess: (_r, id) => {
      removePost(qc, id);
      void qc.invalidateQueries({ queryKey: ["profile"] });
    },
  });
}

export function useToggleFollow(username: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (follow: boolean) => (follow ? api.follow(username) : api.unfollow(username)),
    onMutate: (follow) => {
      const prev = qc.getQueryData<Profile>(keys.profile(username));
      if (prev && prev.isFollowing !== follow) {
        qc.setQueryData<Profile>(keys.profile(username), {
          ...prev,
          isFollowing: follow,
          followerCount: prev.followerCount + (follow ? 1 : -1),
        });
      }
      return { prev };
    },
    onError: (_e, _f, ctx) => ctx?.prev && qc.setQueryData(keys.profile(username), ctx.prev),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["profile"] });
      void qc.invalidateQueries({ queryKey: keys.feed });
    },
  });
}
