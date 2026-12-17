import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Bookmark, Camera, Grid3x3 } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { PostGrid } from "@/components/post-grid";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { PageSpinner, Spinner } from "@/components/ui/spinner";
import { useInfiniteScroll } from "@/hooks/useInfiniteScroll";
import { api, ApiError } from "@/lib/api";
import { keys, nextPage, usePostList, useToggleFollow } from "@/lib/queries";
import { cn, compact } from "@/lib/utils";

function FollowList({
  username,
  dir,
  onClose,
}: {
  username: string;
  dir: "followers" | "following";
  onClose: () => void;
}) {
  const q = useInfiniteQuery({
    queryKey: keys.follows(username, dir),
    queryFn: ({ pageParam }) => api.followers(username, dir, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextPage,
  });
  const users = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={dir === "followers" ? "Followers" : "Following"}
      className="w-[min(92vw,25rem)]"
    >
      <ul className="max-h-[60vh] overflow-y-auto p-2">
        {q.isLoading && <Spinner className="mx-auto my-6" />}
        {users.map((u) => (
          <li key={u.id}>
            <Link
              to={`/u/${u.username}`}
              onClick={onClose}
              className="flex items-center gap-3 rounded-lg p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <Avatar src={u.avatarUrl} name={u.username} size={40} />
              <span>
                <span className="block text-sm font-semibold">{u.username}</span>
                <span className="block text-sm text-neutral-500">{u.displayName}</span>
              </span>
            </Link>
          </li>
        ))}
        {!q.isLoading && users.length === 0 && (
          <p className="py-8 text-center text-sm text-neutral-500">No one yet.</p>
        )}
        {q.hasNextPage && (
          <Button variant="link" className="mx-auto block" onClick={() => q.fetchNextPage()}>
            Load more
          </Button>
        )}
      </ul>
    </Dialog>
  );
}

function Grid({ username, tab }: { username: string; tab: "posts" | "saved" }) {
  const q = usePostList(tab === "saved" ? keys.saved : keys.userPosts(username), (c) =>
    tab === "saved" ? api.saved(c) : api.userPosts(username, c),
  );
  const sentinel = useInfiniteScroll(
    () => q.fetchNextPage(),
    !!q.hasNextPage && !q.isFetchingNextPage,
  );
  if (q.isLoading) return <PageSpinner />;
  const posts = q.data?.pages.flatMap((p) => p.items) ?? [];
  if (posts.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <span className="rounded-full border-2 border-current p-4">
          {tab === "saved" ? <Bookmark className="h-8 w-8" /> : <Camera className="h-8 w-8" />}
        </span>
        <h3 className="text-2xl font-extrabold">{tab === "saved" ? "Save" : "No posts yet"}</h3>
        {tab === "saved" && (
          <p className="text-sm text-neutral-500">
            Save photos and videos that you want to see again.
          </p>
        )}
      </div>
    );
  }
  return (
    <>
      <PostGrid posts={posts} />
      <div ref={sentinel} />
      {q.isFetchingNextPage && <Spinner className="mx-auto my-6" />}
    </>
  );
}

export function ProfilePage() {
  const { username = "" } = useParams();
  const profile = useQuery({
    queryKey: keys.profile(username),
    queryFn: () => api.profile(username),
    retry: false,
  });
  const follow = useToggleFollow(username);
  const [tab, setTab] = useState<"posts" | "saved">("posts");
  const [list, setList] = useState<"followers" | "following" | null>(null);

  if (profile.isLoading) return <PageSpinner />;
  if (profile.error instanceof ApiError && profile.error.status === 404) {
    return (
      <div className="py-24 text-center">
        <h2 className="text-2xl font-semibold">Sorry, this page isn&apos;t available.</h2>
        <Link to="/" className="mt-4 inline-block text-sky-500">
          Go back to Tessera
        </Link>
      </div>
    );
  }
  const p = profile.data;
  if (!p) return null;

  const stats = (
    <>
      <span>
        <b>{compact(p.postCount)}</b> {p.postCount === 1 ? "post" : "posts"}
      </span>
      <button onClick={() => setList("followers")}>
        <b>{compact(p.followerCount)}</b> {p.followerCount === 1 ? "follower" : "followers"}
      </button>
      <button onClick={() => setList("following")}>
        <b>{compact(p.followingCount)}</b> following
      </button>
    </>
  );

  return (
    <div className="mx-auto max-w-[935px] px-0 pt-4 sm:px-5 sm:pt-8">
      <header className="flex items-start gap-6 px-4 pb-6 sm:gap-20 sm:px-12">
        <Avatar
          src={p.avatarUrl}
          name={p.username}
          size={150}
          className="h-20 w-20 sm:h-[150px] sm:w-[150px]"
        />
        <section className="flex min-w-0 flex-1 flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl">{p.username}</h1>
            {p.isMe ? (
              <Link to="/settings">
                <Button variant="secondary">Edit profile</Button>
              </Link>
            ) : (
              <Button
                variant={p.isFollowing ? "secondary" : "primary"}
                onClick={() => follow.mutate(!p.isFollowing)}
              >
                {p.isFollowing ? "Following" : "Follow"}
              </Button>
            )}
          </div>
          <div className="hidden gap-10 sm:flex">{stats}</div>
          <div className="text-sm">
            <p className="font-semibold">{p.displayName}</p>
            {p.bio && <p className="whitespace-pre-line">{p.bio}</p>}
          </div>
        </section>
      </header>
      <div className="flex justify-around border-t border-neutral-200 py-3 text-sm sm:hidden dark:border-neutral-800">
        {stats}
      </div>

      <div className="flex justify-center gap-14 border-t border-neutral-200 text-xs font-semibold tracking-widest uppercase dark:border-neutral-800">
        {(["posts", ...(p.isMe ? (["saved"] as const) : [])] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            aria-pressed={tab === t}
            className={cn(
              "-mt-px flex items-center gap-1.5 border-t py-4",
              tab === t ? "border-current" : "border-transparent text-neutral-500",
            )}
          >
            {t === "posts" ? <Grid3x3 className="h-3 w-3" /> : <Bookmark className="h-3 w-3" />} {t}
          </button>
        ))}
      </div>
      <Grid username={username} tab={tab} />
      {list && <FollowList username={username} dir={list} onClose={() => setList(null)} />}
    </div>
  );
}
