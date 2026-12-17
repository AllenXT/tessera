import { Compass } from "lucide-react";
import { Link } from "react-router";
import { PostCard } from "@/components/post-card";
import { PostGrid } from "@/components/post-grid";
import { PageSpinner, Spinner } from "@/components/ui/spinner";
import { useInfiniteScroll } from "@/hooks/useInfiniteScroll";
import { api } from "@/lib/api";
import { keys, usePostList } from "@/lib/queries";

export function FeedPage() {
  const q = usePostList(keys.feed, api.feed);
  const sentinel = useInfiniteScroll(
    () => q.fetchNextPage(),
    !!q.hasNextPage && !q.isFetchingNextPage,
  );
  const posts = q.data?.pages.flatMap((p) => p.items) ?? [];

  if (q.isLoading) return <PageSpinner />;
  return (
    <div className="mx-auto max-w-[470px] sm:pt-6">
      {posts.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-6 py-24 text-center">
          <Compass className="h-14 w-14 stroke-1" />
          <h2 className="text-xl font-semibold">Your feed is empty</h2>
          <p className="text-sm text-neutral-500">
            Follow people to see their photos and videos here.
          </p>
          <Link to="/explore" className="font-semibold text-sky-500">
            Explore posts
          </Link>
        </div>
      ) : (
        posts.map((p) => <PostCard key={p.id} post={p} />)
      )}
      <div ref={sentinel} />
      {q.isFetchingNextPage && <Spinner className="mx-auto my-6" />}
      {!q.hasNextPage && posts.length > 0 && (
        <p className="py-10 text-center text-sm text-neutral-500">You&apos;re all caught up</p>
      )}
    </div>
  );
}

export function ExplorePage() {
  const q = usePostList(keys.explore, api.explore);
  const sentinel = useInfiniteScroll(
    () => q.fetchNextPage(),
    !!q.hasNextPage && !q.isFetchingNextPage,
  );
  if (q.isLoading) return <PageSpinner />;
  const posts = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div className="mx-auto max-w-[935px] sm:px-5 sm:py-6">
      {posts.length === 0 ? (
        <p className="py-24 text-center text-neutral-500">
          Nothing here yet. Be the first to post!
        </p>
      ) : (
        <PostGrid posts={posts} />
      )}
      <div ref={sentinel} />
      {q.isFetchingNextPage && <Spinner className="mx-auto my-6" />}
    </div>
  );
}
