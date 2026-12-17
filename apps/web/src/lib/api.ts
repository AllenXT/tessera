// Thin typed client over fetch. Request and response types come from the
// shared zod schemas, so a server contract change breaks the build here.
import type {
  Comment,
  CreateCommentInput,
  CreatePostInput,
  LoginInput,
  Me,
  Media,
  Notification,
  Page,
  Post,
  PresignUploadInput,
  PresignUploadResult,
  Profile,
  RegisterInput,
  SearchResult,
  UpdateProfileInput,
  UserSummary,
} from "@tessera/shared";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: "same-origin",
    headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data.error ?? "error",
      data.message ?? res.statusText,
      data.details,
    );
  }
  return data as T;
}

const q = (params: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : "";
};

export type PageParam = string | undefined;
export type TagPage = Page<Post> & { postCount: number };

export const api = {
  register: (b: RegisterInput) => request<Me>("POST", "/auth/register", b),
  login: (b: LoginInput) => request<Me>("POST", "/auth/login", b),
  logout: () => request<void>("POST", "/auth/logout"),
  me: () => request<Me>("GET", "/auth/me"),
  updateMe: (b: UpdateProfileInput) => request<Me>("PATCH", "/me", b),

  profile: (username: string) => request<Profile>("GET", `/users/${username}`),
  userPosts: (username: string, cursor: PageParam) =>
    request<Page<Post>>("GET", `/users/${username}/posts${q({ cursor })}`),
  saved: (cursor: PageParam) => request<Page<Post>>("GET", `/me/saved${q({ cursor })}`),
  follow: (username: string) => request<void>("PUT", `/users/${username}/follow`),
  unfollow: (username: string) => request<void>("DELETE", `/users/${username}/follow`),
  followers: (username: string, dir: "followers" | "following", cursor: PageParam) =>
    request<Page<UserSummary>>("GET", `/users/${username}/${dir}${q({ cursor, limit: 30 })}`),

  feed: (cursor: PageParam) => request<Page<Post>>("GET", `/feed${q({ cursor, limit: 8 })}`),
  explore: (cursor: PageParam) => request<Page<Post>>("GET", `/explore${q({ cursor, limit: 24 })}`),
  tag: (tag: string, cursor: PageParam) =>
    request<TagPage>("GET", `/tags/${encodeURIComponent(tag)}/posts${q({ cursor, limit: 24 })}`),
  search: (term: string) => request<SearchResult>("GET", `/search${q({ q: term })}`),

  post: (id: string) => request<Post>("GET", `/posts/${id}`),
  createPost: (b: CreatePostInput) => request<Post>("POST", "/posts", b),
  deletePost: (id: string) => request<void>("DELETE", `/posts/${id}`),
  like: (id: string) => request<{ likeCount: number }>("PUT", `/posts/${id}/like`),
  unlike: (id: string) => request<{ likeCount: number }>("DELETE", `/posts/${id}/like`),
  save: (id: string) => request<void>("PUT", `/posts/${id}/save`),
  unsave: (id: string) => request<void>("DELETE", `/posts/${id}/save`),

  comments: (postId: string, cursor: PageParam) =>
    request<Page<Comment>>("GET", `/posts/${postId}/comments${q({ cursor, limit: 20 })}`),
  addComment: (postId: string, b: CreateCommentInput) =>
    request<Comment>("POST", `/posts/${postId}/comments`, b),
  deleteComment: (id: string) => request<void>("DELETE", `/comments/${id}`),

  presign: (b: PresignUploadInput) => request<PresignUploadResult>("POST", "/uploads", b),
  completeUpload: (id: string) => request<Media>("POST", `/uploads/${id}/complete`),
  media: (id: string) => request<Media>("GET", `/media/${id}`),

  notifications: (cursor: PageParam) =>
    request<Page<Notification>>("GET", `/notifications${q({ cursor, limit: 20 })}`),
  unreadCount: () => request<{ count: number }>("GET", "/notifications/unread-count"),
  markRead: () => request<void>("POST", "/notifications/read"),
};
