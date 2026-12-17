import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import type { Comment, Page, Post } from "@tessera/shared";
import { CaptionText } from "@/components/caption";
import { Carousel, postAspect } from "@/components/media";
import { PostActions, PostHeader } from "@/components/post-parts";
import { Avatar } from "@/components/ui/avatar";
import { Spinner } from "@/components/ui/spinner";
import { useProcessingPoll } from "@/hooks/useProcessingPoll";
import { api } from "@/lib/api";
import { keys, nextPage, patchPost } from "@/lib/queries";
import { cn, timeAgo } from "@/lib/utils";

function CommentRow({ c, onDelete }: { c: Comment; onDelete?: () => void }) {
  return (
    <li className="group flex gap-3 py-2">
      <Link to={`/u/${c.author.username}`} className="shrink-0">
        <Avatar src={c.author.avatarUrl} name={c.author.username} size={32} />
      </Link>
      <div className="min-w-0 flex-1 text-sm">
        <p className="break-words whitespace-pre-line">
          <Link to={`/u/${c.author.username}`} className="mr-1.5 font-semibold">
            {c.author.username}
          </Link>
          <CaptionText text={c.body} />
        </p>
        <p className="mt-1 text-xs text-neutral-500">{timeAgo(c.createdAt)}</p>
      </div>
      {onDelete && (
        <button
          aria-label="Delete comment"
          onClick={onDelete}
          className="self-start p-1 text-neutral-400 opacity-0 group-hover:opacity-100 hover:text-red-500 focus:opacity-100"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      )}
    </li>
  );
}

/** Post with its full comment thread: the modal on desktop, a page on mobile. */
export function PostDetail({
  post,
  onDeleted,
  layout,
}: {
  post: Post;
  onDeleted?: () => void;
  layout: "modal" | "page";
}) {
  useProcessingPoll(post);
  const qc = useQueryClient();
  const input = useRef<HTMLTextAreaElement>(null);
  const [body, setBody] = useState("");

  const comments = useInfiniteQuery({
    queryKey: keys.comments(post.id),
    queryFn: ({ pageParam }) => api.comments(post.id, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextPage,
  });

  const add = useMutation({
    mutationFn: (text: string) => api.addComment(post.id, { body: text }),
    onSuccess: (c) => {
      setBody("");
      qc.setQueryData<InfiniteData<Page<Comment>>>(keys.comments(post.id), (d) => {
        if (!d) return d;
        const pages = [...d.pages];
        const last = pages[pages.length - 1]!;
        pages[pages.length - 1] = { ...last, items: [...last.items, c] };
        return { ...d, pages };
      });
      patchPost(qc, post.id, (p) => ({ ...p, commentCount: p.commentCount + 1 }));
    },
    onError: (e) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteComment(id),
    onSuccess: (_r, id) => {
      qc.setQueryData<InfiniteData<Page<Comment>>>(keys.comments(post.id), (d) =>
        d
          ? {
              ...d,
              pages: d.pages.map((pg) => ({ ...pg, items: pg.items.filter((c) => c.id !== id) })),
            }
          : d,
      );
      patchPost(qc, post.id, (p) => ({ ...p, commentCount: Math.max(0, p.commentCount - 1) }));
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (body.trim()) add.mutate(body.trim());
  };
  const all = comments.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div
      className={cn("flex flex-col md:flex-row", layout === "modal" && "md:h-[min(90vh,52rem)]")}
    >
      <div className="flex items-center bg-black md:h-full md:min-w-0 md:flex-1">
        <Carousel
          items={post.media}
          alt={post.caption || `Post by ${post.author.username}`}
          aspect={postAspect(post.media)}
          // In the desktop modal the media fills the height; elsewhere it keeps its ratio.
          className={cn("w-full", layout === "modal" && "md:aspect-auto md:h-full")}
        />
      </div>
      <div className="flex min-h-0 flex-col border-neutral-200 md:w-[400px] md:border-l dark:border-neutral-800">
        <div className="border-b border-neutral-200 dark:border-neutral-800">
          <PostHeader post={post} onDeleted={onDeleted} />
        </div>
        <div className="min-h-32 flex-1 overflow-y-auto px-3">
          {post.caption && (
            <div className="flex gap-3 py-3">
              <Avatar src={post.author.avatarUrl} name={post.author.username} size={32} />
              <p className="text-sm break-words whitespace-pre-line">
                <Link to={`/u/${post.author.username}`} className="mr-1.5 font-semibold">
                  {post.author.username}
                </Link>
                <CaptionText text={post.caption} />
              </p>
            </div>
          )}
          <ul aria-label="Comments">
            {all.map((c) => (
              <CommentRow
                key={c.id}
                c={c}
                onDelete={c.canDelete ? () => remove.mutate(c.id) : undefined}
              />
            ))}
          </ul>
          {comments.isLoading && <Spinner className="mx-auto my-4" />}
          {comments.hasNextPage && (
            <button
              onClick={() => comments.fetchNextPage()}
              className="my-2 text-sm text-neutral-500 hover:text-neutral-800"
            >
              Load more comments
            </button>
          )}
          {!comments.isLoading && all.length === 0 && !post.caption && (
            <p className="py-10 text-center text-sm text-neutral-500">
              No comments yet. Start the conversation.
            </p>
          )}
        </div>
        <div className="border-t border-neutral-200 pt-1 pb-2 dark:border-neutral-800">
          <PostActions post={post} onComment={() => input.current?.focus()} />
          <p className="px-3 text-xs text-neutral-500">
            {new Date(post.createdAt).toLocaleDateString("en", { dateStyle: "long" })}
          </p>
        </div>
        <form
          onSubmit={submit}
          className="flex items-center gap-2 border-t border-neutral-200 px-3 py-2 dark:border-neutral-800"
        >
          <textarea
            ref={input}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) submit(e);
            }}
            rows={1}
            maxLength={1000}
            placeholder="Add a comment…"
            aria-label="Add a comment"
            className="max-h-24 flex-1 resize-none bg-transparent py-1.5 text-sm outline-none"
          />
          <button
            type="submit"
            disabled={!body.trim() || add.isPending}
            className="text-sm font-semibold text-sky-500 disabled:opacity-40"
          >
            Post
          </button>
        </form>
      </div>
    </div>
  );
}
