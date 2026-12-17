import { Heart, Layers, MessageCircle } from "lucide-react";
import { Link, useLocation } from "react-router";
import type { Post } from "@tessera/shared";
import { Thumb } from "@/components/media";
import { compact } from "@/lib/utils";

/** Square grid; clicking opens the post in a modal over the current page. */
export function PostGrid({ posts }: { posts: Post[] }) {
  const location = useLocation();
  return (
    <div className="grid grid-cols-3 gap-0.5 sm:gap-1">
      {posts.map((p) => (
        <Link
          key={p.id}
          to={`/p/${p.id}`}
          state={{ background: location }}
          className="group relative block"
          aria-label={`Open post by ${p.author.username}`}
        >
          <Thumb media={p.media[0]} alt={p.caption || `Post by ${p.author.username}`} />
          {p.media.length > 1 && (
            <Layers className="absolute top-2 right-2 h-5 w-5 text-white drop-shadow" />
          )}
          <div className="absolute inset-0 hidden items-center justify-center gap-6 bg-black/35 font-semibold text-white group-hover:flex">
            <span className="flex items-center gap-1.5">
              <Heart className="h-5 w-5 fill-white" /> {compact(p.likeCount)}
            </span>
            <span className="flex items-center gap-1.5">
              <MessageCircle className="h-5 w-5 -scale-x-100 fill-white" />{" "}
              {compact(p.commentCount)}
            </span>
          </div>
        </Link>
      ))}
    </div>
  );
}
