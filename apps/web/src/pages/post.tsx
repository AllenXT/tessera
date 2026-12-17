import * as D from "@radix-ui/react-dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router";
import type { Post } from "@tessera/shared";
import { PostDetail } from "@/components/post-detail";
import { PageSpinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { keys } from "@/lib/queries";

function usePost(id: string) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: keys.post(id),
    queryFn: () => api.post(id),
    // Show the copy from the grid/feed instantly while the fresh one loads.
    initialData: () => {
      for (const [, data] of qc.getQueriesData<{ pages: { items: Post[] }[] }>({
        queryKey: keys.posts,
      })) {
        const hit = data?.pages.flatMap((p) => p.items).find((p) => p.id === id);
        if (hit) return hit;
      }
      return undefined;
    },
    retry: false,
  });
}

function Missing() {
  return (
    <div className="py-24 text-center">
      <h2 className="text-2xl font-semibold">This post isn&apos;t available.</h2>
      <Link to="/" className="mt-4 inline-block text-sky-500">
        Go back home
      </Link>
    </div>
  );
}

/** /p/:id opened directly (or refreshed): a normal page. */
export function PostPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const q = usePost(id);
  if (q.isLoading) return <PageSpinner />;
  if (!q.data) return <Missing />;
  return (
    <div className="mx-auto max-w-[935px] border-neutral-200 sm:my-8 sm:border dark:border-neutral-800">
      <PostDetail post={q.data} layout="page" onDeleted={() => navigate("/")} />
    </div>
  );
}

/** /p/:id opened from a grid or feed: a modal over the page you came from. */
export function PostModal() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const q = usePost(id);
  const close = () => navigate(-1);
  return (
    <D.Root open onOpenChange={(o) => !o && close()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-black/65" />
        <D.Close
          aria-label="Close"
          className="fixed top-4 right-4 z-50 rounded-full p-1 text-white hover:bg-white/10"
        >
          <X className="h-7 w-7" />
        </D.Close>
        <D.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-50 max-h-[92vh] w-[min(94vw,1200px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded bg-white focus:outline-none md:overflow-hidden dark:bg-neutral-950"
        >
          <D.Title className="sr-only">Post</D.Title>
          {q.isLoading ? (
            <PageSpinner />
          ) : q.data ? (
            <PostDetail post={q.data} layout="modal" onDeleted={close} />
          ) : (
            <Missing />
          )}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
