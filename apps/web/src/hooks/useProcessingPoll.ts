import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { Post } from "@tessera/shared";
import { api } from "@/lib/api";
import { patchPost } from "@/lib/queries";

/** While a post's media is still being processed, re-fetch it every 2s. */
export function useProcessingPoll(post: Post) {
  const qc = useQueryClient();
  const pending = post.media.some((m) => m.status === "pending" || m.status === "processing");
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(async () => {
      const fresh = await api.post(post.id).catch(() => null);
      if (fresh) patchPost(qc, post.id, (p) => ({ ...p, media: fresh.media }));
    }, 2000);
    return () => clearInterval(t);
  }, [pending, post.id, qc]);
}
