import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { keys, patchPost } from "@/lib/queries";

const MESSAGES: Record<string, string> = {
  like: "Someone liked your post",
  comment: "New comment on your post",
  follow: "You have a new follower",
  mention: "You were mentioned",
};

/**
 * Listens to the Server-Sent Events stream. EventSource sends the session
 * cookie and reconnects on its own after network drops.
 */
export function useNotificationStream(enabled: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    const es = new EventSource("/api/notifications/stream");
    es.addEventListener("notification", (e) => {
      const { type, postId } = JSON.parse((e as MessageEvent<string>).data) as {
        type: string;
        postId?: string;
      };
      void qc.invalidateQueries({ queryKey: keys.unread });
      void qc.invalidateQueries({ queryKey: keys.notifications });
      // Refresh the affected post (like count, comments) wherever it is shown.
      if (postId) {
        void qc.invalidateQueries({ queryKey: keys.post(postId) });
        void qc.invalidateQueries({ queryKey: keys.comments(postId) });
        void api.post(postId).then(
          (fresh) =>
            patchPost(qc, postId, (p) => ({
              ...p,
              likeCount: fresh.likeCount,
              commentCount: fresh.commentCount,
            })),
          () => {},
        );
      }
      toast(MESSAGES[type] ?? "New notification");
    });
    return () => es.close();
  }, [enabled, qc]);
}
