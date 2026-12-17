import { useQuery } from "@tanstack/react-query";
import { Hash, Search as SearchIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { PostGrid } from "@/components/post-grid";
import { Avatar } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { PageSpinner, Spinner } from "@/components/ui/spinner";
import { useInfiniteScroll } from "@/hooks/useInfiniteScroll";
import { api } from "@/lib/api";
import { keys, nextPage } from "@/lib/queries";
import { plural } from "@/lib/utils";
import { useInfiniteQuery } from "@tanstack/react-query";

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get("q") ?? "");
  const term = useDebounced(text.trim(), 250);
  useEffect(() => {
    setParams(term ? { q: term } : {}, { replace: true });
  }, [term, setParams]);
  const results = useQuery({
    queryKey: keys.search(term),
    queryFn: () => api.search(term),
    enabled: term.length > 0,
  });

  return (
    <div className="mx-auto max-w-xl px-4 py-6">
      <h1 className="mb-4 text-2xl font-bold">Search</h1>
      <div className="relative">
        <SearchIcon className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-neutral-400" />
        <Input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Search people or #tags"
          aria-label="Search"
          className="pl-9"
        />
      </div>
      {results.isFetching && <Spinner className="mx-auto my-6" />}
      {results.data && (
        <ul className="mt-4">
          {results.data.users.map((u) => (
            <li key={u.id}>
              <Link
                to={`/u/${u.username}`}
                className="flex items-center gap-3 rounded-lg p-2 hover:bg-neutral-100 dark:hover:bg-neutral-900"
              >
                <Avatar src={u.avatarUrl} name={u.username} size={44} />
                <span>
                  <span className="block text-sm font-semibold">{u.username}</span>
                  <span className="block text-sm text-neutral-500">{u.displayName}</span>
                </span>
              </Link>
            </li>
          ))}
          {results.data.tags.map((t) => (
            <li key={t.tag}>
              <Link
                to={`/tags/${encodeURIComponent(t.tag)}`}
                className="flex items-center gap-3 rounded-lg p-2 hover:bg-neutral-100 dark:hover:bg-neutral-900"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-full border border-neutral-300 dark:border-neutral-700">
                  <Hash className="h-5 w-5" />
                </span>
                <span>
                  <span className="block text-sm font-semibold">#{t.tag}</span>
                  <span className="block text-sm text-neutral-500">
                    {plural(t.postCount, "post")}
                  </span>
                </span>
              </Link>
            </li>
          ))}
          {results.data.users.length === 0 && results.data.tags.length === 0 && (
            <p className="py-10 text-center text-sm text-neutral-500">No results found.</p>
          )}
        </ul>
      )}
    </div>
  );
}

export function TagPage() {
  const { tag = "" } = useParams();
  const q = useInfiniteQuery({
    queryKey: keys.tag(tag),
    queryFn: ({ pageParam }) => api.tag(tag, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextPage,
  });
  const sentinel = useInfiniteScroll(
    () => q.fetchNextPage(),
    !!q.hasNextPage && !q.isFetchingNextPage,
  );
  if (q.isLoading) return <PageSpinner />;
  const posts = q.data?.pages.flatMap((p) => p.items) ?? [];
  const count = q.data?.pages[0]?.postCount ?? 0;
  return (
    <div className="mx-auto max-w-[935px] sm:px-5 sm:py-8">
      <header className="flex items-center gap-6 px-4 py-6 sm:gap-12">
        <span className="flex h-20 w-20 items-center justify-center rounded-full bg-neutral-100 sm:h-36 sm:w-36 dark:bg-neutral-900">
          <Hash className="h-10 w-10 sm:h-16 sm:w-16" />
        </span>
        <div>
          <h1 className="text-2xl">#{tag}</h1>
          <p className="mt-1 text-neutral-500">{plural(count, "post")}</p>
        </div>
      </header>
      {posts.length > 0 ? (
        <PostGrid posts={posts} />
      ) : (
        <p className="py-16 text-center text-neutral-500">No posts with this tag yet.</p>
      )}
      <div ref={sentinel} />
    </div>
  );
}
