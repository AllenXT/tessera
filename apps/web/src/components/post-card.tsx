import { Heart } from "lucide-react";
import { useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import type { Post } from "@tessera/shared";
import { CaptionText } from "@/components/caption";
import { Carousel, postAspect } from "@/components/media";
import { PostActions, PostHeader } from "@/components/post-parts";
import { useProcessingPoll } from "@/hooks/useProcessingPoll";
import { useToggleLike } from "@/lib/queries";
import { plural } from "@/lib/utils";

/** A post in the home feed. Double-tap (or double-click) the media to like. */
export function PostCard({ post }: { post: Post }) {
  useProcessingPoll(post);
  const location = useLocation();
  const like = useToggleLike();
  const [hearts, setHearts] = useState(0);
  const lastTap = useRef(0);
  const [expanded, setExpanded] = useState(false);

  const onTap = () => {
    const now = Date.now();
    if (now - lastTap.current < 300) {
      setHearts((h) => h + 1);
      if (!post.likedByMe) like.mutate({ id: post.id, like: true }); // double-tap only ever likes
    }
    lastTap.current = now;
  };
  const longCaption = post.caption.length > 120;

  return (
    <article
      aria-label={`Post by ${post.author.username}`}
      className="border-b border-neutral-200 pb-4 sm:mb-4 dark:border-neutral-800"
    >
      <PostHeader post={post} />
      <div className="relative select-none sm:overflow-hidden sm:rounded" onClick={onTap}>
        <Carousel
          items={post.media}
          alt={post.caption || `Post by ${post.author.username}`}
          aspect={postAspect(post.media)}
        />
        {hearts > 0 && (
          <Heart
            key={hearts}
            aria-hidden
            className="animate-heart-pop pointer-events-none absolute top-1/2 left-1/2 -mt-12 -ml-12 h-24 w-24 fill-white text-white drop-shadow-lg"
          />
        )}
      </div>
      <div className="pt-1">
        <PostActions post={post} />
        {post.caption && (
          <p className="mt-1 px-3 text-sm whitespace-pre-line">
            <Link to={`/u/${post.author.username}`} className="mr-1.5 font-semibold">
              {post.author.username}
            </Link>
            <CaptionText
              text={longCaption && !expanded ? `${post.caption.slice(0, 120)}…` : post.caption}
            />
            {longCaption && !expanded && (
              <button onClick={() => setExpanded(true)} className="ml-1 text-neutral-500">
                more
              </button>
            )}
          </p>
        )}
        {post.commentCount > 0 && (
          <Link
            to={`/p/${post.id}`}
            state={{ background: location }}
            className="mt-1 block px-3 text-sm text-neutral-500"
          >
            View{" "}
            {post.commentCount === 1 ? "1 comment" : `all ${plural(post.commentCount, "comment")}`}
          </Link>
        )}
      </div>
    </article>
  );
}
