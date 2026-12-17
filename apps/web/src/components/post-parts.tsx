import { Bookmark, Heart, Link2, MessageCircle, MoreHorizontal, Trash2 } from "lucide-react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { useState } from "react";
import { Link, useLocation } from "react-router";
import { toast } from "sonner";
import type { Post } from "@tessera/shared";
import { Avatar } from "@/components/ui/avatar";
import { useDeletePost, useMe, useToggleLike, useToggleSave } from "@/lib/queries";
import { cn, plural, timeAgo } from "@/lib/utils";

export function PostHeader({ post, onDeleted }: { post: Post; onDeleted?: () => void }) {
  const { data: me } = useMe();
  const del = useDeletePost();
  const mine = me?.id === post.author.id;
  const copy = async () => {
    await navigator.clipboard?.writeText(`${location.origin}/p/${post.id}`);
    toast("Link copied");
  };
  return (
    <div className="flex items-center gap-3 px-3 py-2.5">
      <Link to={`/u/${post.author.username}`} className="flex min-w-0 items-center gap-3">
        <Avatar src={post.author.avatarUrl} name={post.author.username} size={32} />
        <span className="truncate text-sm font-semibold">{post.author.username}</span>
      </Link>
      <span className="text-sm text-neutral-500">• {timeAgo(post.createdAt)}</span>
      <Menu.Root>
        <Menu.Trigger
          aria-label="More options"
          className="ml-auto rounded-full p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800"
        >
          <MoreHorizontal className="h-5 w-5" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content
            align="end"
            className="z-50 min-w-44 overflow-hidden rounded-xl border border-neutral-200 bg-white py-1 text-sm shadow-lg dark:border-neutral-800 dark:bg-neutral-900"
          >
            <Menu.Item
              onSelect={copy}
              className="flex cursor-pointer items-center gap-2 px-3 py-2 outline-none data-highlighted:bg-neutral-100 dark:data-highlighted:bg-neutral-800"
            >
              <Link2 className="h-4 w-4" /> Copy link
            </Menu.Item>
            {mine && (
              <Menu.Item
                onSelect={() => {
                  if (!confirm("Delete this post? This cannot be undone.")) return;
                  del.mutate(post.id, {
                    onSuccess: () => {
                      toast("Post deleted");
                      onDeleted?.();
                    },
                    onError: (e) => toast.error(e.message),
                  });
                }}
                className="flex cursor-pointer items-center gap-2 px-3 py-2 text-red-500 outline-none data-highlighted:bg-red-50 dark:data-highlighted:bg-red-950"
              >
                <Trash2 className="h-4 w-4" /> Delete
              </Menu.Item>
            )}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
    </div>
  );
}

export function PostActions({ post, onComment }: { post: Post; onComment?: () => void }) {
  const like = useToggleLike();
  const save = useToggleSave();
  const location = useLocation();
  const [bump, setBump] = useState(0);
  return (
    <div className="px-3">
      <div className="-ml-2 flex items-center">
        <button
          aria-label={post.likedByMe ? "Unlike" : "Like"}
          aria-pressed={post.likedByMe}
          onClick={() => {
            setBump((b) => b + 1);
            like.mutate({ id: post.id, like: !post.likedByMe });
          }}
          className="p-2 hover:opacity-60"
        >
          <Heart
            key={bump}
            className={cn("h-6 w-6", post.likedByMe && "animate-like fill-rose-500 text-rose-500")}
          />
        </button>
        {onComment ? (
          <button aria-label="Comment" onClick={onComment} className="p-2 hover:opacity-60">
            <MessageCircle className="h-6 w-6 -scale-x-100" />
          </button>
        ) : (
          <Link
            aria-label="Comment"
            to={`/p/${post.id}`}
            state={{ background: location }}
            className="p-2 hover:opacity-60"
          >
            <MessageCircle className="h-6 w-6 -scale-x-100" />
          </Link>
        )}
        <button
          aria-label={post.savedByMe ? "Remove from saved" : "Save"}
          aria-pressed={post.savedByMe}
          onClick={() => save.mutate({ id: post.id, save: !post.savedByMe })}
          className="ml-auto p-2 hover:opacity-60"
        >
          <Bookmark className={cn("h-6 w-6", post.savedByMe && "fill-current")} />
        </button>
      </div>
      <p className="text-sm font-semibold">{plural(post.likeCount, "like")}</p>
    </div>
  );
}
