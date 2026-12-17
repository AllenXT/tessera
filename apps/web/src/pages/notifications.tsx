import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link, useLocation } from "react-router";
import type { Notification } from "@tessera/shared";
import { Avatar } from "@/components/ui/avatar";
import { PageSpinner, Spinner } from "@/components/ui/spinner";
import { useInfiniteScroll } from "@/hooks/useInfiniteScroll";
import { api } from "@/lib/api";
import { keys, nextPage } from "@/lib/queries";
import { cn, timeAgo } from "@/lib/utils";

const verb: Record<Notification["type"], string> = {
  like: "liked your post.",
  comment: "commented:",
  follow: "started following you.",
  mention: "mentioned you:",
};

export function NotificationsPage() {
  const qc = useQueryClient();
  const location = useLocation();
  const q = useInfiniteQuery({
    queryKey: keys.notifications,
    queryFn: ({ pageParam }) => api.notifications(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextPage,
  });
  const markRead = useMutation({
    mutationFn: api.markRead,
    onSuccess: () => qc.setQueryData(keys.unread, { count: 0 }),
  });
  // Opening the page marks everything as seen (the list keeps its highlights).
  const loaded = q.isSuccess;
  const { mutate } = markRead;
  useEffect(() => {
    if (loaded) mutate();
  }, [loaded, mutate]);
  const sentinel = useInfiniteScroll(
    () => q.fetchNextPage(),
    !!q.hasNextPage && !q.isFetchingNextPage,
  );

  if (q.isLoading) return <PageSpinner />;
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div className="mx-auto max-w-xl py-4">
      <h1 className="px-4 pb-4 text-2xl font-bold">Notifications</h1>
      {items.length === 0 && (
        <p className="py-16 text-center text-neutral-500">
          Activity on your posts will show up here.
        </p>
      )}
      <ul>
        {items.map((n) => (
          <li
            key={n.id}
            className={cn(
              "flex items-center gap-3 px-4 py-2.5",
              !n.read && "bg-sky-50 dark:bg-sky-950/40",
            )}
          >
            <Link to={`/u/${n.actor.username}`}>
              <Avatar src={n.actor.avatarUrl} name={n.actor.username} size={44} />
            </Link>
            <p className="min-w-0 flex-1 text-sm">
              <Link to={`/u/${n.actor.username}`} className="font-semibold">
                {n.actor.username}
              </Link>{" "}
              {verb[n.type]} {n.commentBody && <span className="break-words">{n.commentBody}</span>}{" "}
              <span className="text-neutral-500">{timeAgo(n.createdAt)}</span>
            </p>
            {n.postId && (
              <Link to={`/p/${n.postId}`} state={{ background: location }} className="shrink-0">
                {n.postThumbUrl ? (
                  <img src={n.postThumbUrl} alt="" className="h-11 w-11 rounded object-cover" />
                ) : (
                  <span className="block h-11 w-11 rounded bg-neutral-200 dark:bg-neutral-800" />
                )}
              </Link>
            )}
          </li>
        ))}
      </ul>
      <div ref={sentinel} />
      {q.isFetchingNextPage && <Spinner className="mx-auto my-6" />}
    </div>
  );
}
