// API contract shared by the server and the web app. Every request body is
// validated with these schemas on the server, and the web app derives its
// types from them, so a breaking change fails type-checking on both sides.
import { z } from "zod";

export const USERNAME_RE = /^[a-z0-9._]{3,30}$/;

export const Username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(USERNAME_RE, "3–30 characters: lowercase letters, numbers, dots and underscores");

export const Password = z.string().min(8, "At least 8 characters").max(128);

export const RegisterInput = z.object({
  username: Username,
  email: z.email().trim().toLowerCase().max(254),
  password: Password,
  displayName: z.string().trim().min(1).max(50).optional(),
});
export type RegisterInput = z.infer<typeof RegisterInput>;

export const LoginInput = z.object({
  // Accepts a username or an email address.
  login: z.string().trim().toLowerCase().min(1).max(254),
  password: z.string().min(1).max(128),
});
export type LoginInput = z.infer<typeof LoginInput>;

export const UpdateProfileInput = z.object({
  displayName: z.string().trim().min(1).max(50).optional(),
  bio: z.string().trim().max(150).optional(),
  avatarMediaId: z.uuid().nullable().optional(),
});
export type UpdateProfileInput = z.infer<typeof UpdateProfileInput>;

export const UserSummary = z.object({
  id: z.uuid(),
  username: z.string(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
});
export type UserSummary = z.infer<typeof UserSummary>;

export const Me = UserSummary.extend({
  email: z.string(),
  bio: z.string(),
});
export type Me = z.infer<typeof Me>;

export const Profile = UserSummary.extend({
  bio: z.string(),
  postCount: z.number().int(),
  followerCount: z.number().int(),
  followingCount: z.number().int(),
  isMe: z.boolean(),
  isFollowing: z.boolean(),
});
export type Profile = z.infer<typeof Profile>;

export const MediaKind = z.enum(["image", "video"]);
export type MediaKind = z.infer<typeof MediaKind>;

export const MediaStatus = z.enum(["pending", "processing", "ready", "failed"]);
export type MediaStatus = z.infer<typeof MediaStatus>;

export const Media = z.object({
  id: z.uuid(),
  kind: MediaKind,
  status: MediaStatus,
  /** Full-size display URL (image) or playable URL (video). */
  url: z.string().nullable(),
  /** Square-ish grid thumbnail (image) or poster frame (video). */
  thumbUrl: z.string().nullable(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  /** Compact placeholder painted while the image loads. */
  blurhash: z.string().nullable(),
});
export type Media = z.infer<typeof Media>;

export const ALLOWED_UPLOAD_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/quicktime",
  "video/webm",
] as const;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;

export const PresignUploadInput = z
  .object({
    contentType: z.enum(ALLOWED_UPLOAD_TYPES),
    size: z.number().int().positive(),
  })
  .refine(
    (v) => v.size <= (v.contentType.startsWith("video/") ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES),
    { message: "File too large", path: ["size"] },
  );
export type PresignUploadInput = z.infer<typeof PresignUploadInput>;

export const PresignUploadResult = z.object({
  mediaId: z.uuid(),
  uploadUrl: z.string(),
  method: z.literal("PUT"),
  headers: z.record(z.string(), z.string()),
});
export type PresignUploadResult = z.infer<typeof PresignUploadResult>;

export const MAX_CAPTION = 2200;
export const MAX_MEDIA_PER_POST = 10;

export const CreatePostInput = z.object({
  caption: z.string().trim().max(MAX_CAPTION).default(""),
  mediaIds: z.array(z.uuid()).min(1).max(MAX_MEDIA_PER_POST),
});
export type CreatePostInput = z.infer<typeof CreatePostInput>;

export const Post = z.object({
  id: z.uuid(),
  author: UserSummary,
  caption: z.string(),
  media: z.array(Media),
  likeCount: z.number().int(),
  commentCount: z.number().int(),
  likedByMe: z.boolean(),
  savedByMe: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type Post = z.infer<typeof Post>;

export const CreateCommentInput = z.object({
  body: z.string().trim().min(1).max(1000),
});
export type CreateCommentInput = z.infer<typeof CreateCommentInput>;

export const Comment = z.object({
  id: z.uuid(),
  postId: z.uuid(),
  author: UserSummary,
  body: z.string(),
  createdAt: z.iso.datetime(),
  canDelete: z.boolean(),
});
export type Comment = z.infer<typeof Comment>;

export const NotificationType = z.enum(["like", "comment", "follow", "mention"]);
export type NotificationType = z.infer<typeof NotificationType>;

export const Notification = z.object({
  id: z.uuid(),
  type: NotificationType,
  actor: UserSummary,
  postId: z.uuid().nullable(),
  postThumbUrl: z.string().nullable(),
  commentBody: z.string().nullable(),
  read: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type Notification = z.infer<typeof Notification>;

export const SearchResult = z.object({
  users: z.array(UserSummary),
  tags: z.array(z.object({ tag: z.string(), postCount: z.number().int() })),
});
export type SearchResult = z.infer<typeof SearchResult>;

export const CursorQuery = z.object({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});
export type CursorQuery = z.infer<typeof CursorQuery>;

/** A page of a cursor-paginated list. Pass nextCursor back to get the next page. */
export const page = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.uuid().nullable() });
export type Page<T> = { items: T[]; nextCursor: string | null };

export const ApiError = z.object({
  error: z.string(),
  message: z.string(),
  details: z.unknown().optional(),
});
export type ApiError = z.infer<typeof ApiError>;
