import { decode } from "blurhash";
import { ImageOff, LoaderCircle, Play } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Media } from "@tessera/shared";
import { cn } from "@/lib/utils";

/** Paints a blurhash into a tiny canvas that the browser scales up smoothly. */
function BlurhashCanvas({ hash, className }: { hash: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    try {
      const pixels = decode(hash, 32, 32);
      const img = ctx.createImageData(32, 32);
      img.data.set(pixels);
      ctx.putImageData(img, 0, 0);
    } catch {
      /* invalid hash: leave the neutral background */
    }
  }, [hash]);
  return (
    <canvas
      ref={ref}
      width={32}
      height={32}
      aria-hidden
      className={cn("h-full w-full", className)}
    />
  );
}

/** Image that shows its blurhash placeholder until the real pixels arrive. */
export function BlurImage({
  src,
  blurhash,
  alt,
  className,
  imgClassName,
}: {
  src: string;
  blurhash: string | null;
  alt: string;
  className?: string;
  imgClassName?: string;
}) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className={cn("relative overflow-hidden bg-neutral-100 dark:bg-neutral-900", className)}>
      {blurhash && !loaded && <BlurhashCanvas hash={blurhash} className="absolute inset-0" />}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        className={cn(
          "h-full w-full transition-opacity duration-300",
          loaded ? "opacity-100" : "opacity-0",
          imgClassName,
        )}
      />
    </div>
  );
}

function Pending({ failed }: { failed?: boolean }) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-neutral-100 text-sm text-neutral-500 dark:bg-neutral-900">
      {failed ? (
        <ImageOff className="h-8 w-8" />
      ) : (
        <LoaderCircle className="h-8 w-8 animate-spin" />
      )}
      {failed ? "Could not process this file" : "Processing…"}
    </div>
  );
}

/** Full-size display of one media item inside a post. */
export function MediaView({
  media,
  alt,
  fit = "contain",
}: {
  media: Media;
  alt: string;
  fit?: "contain" | "cover";
}) {
  if (media.status !== "ready" || !media.url) return <Pending failed={media.status === "failed"} />;
  if (media.kind === "video") {
    return (
      <video
        src={media.url}
        poster={media.thumbUrl ?? undefined}
        controls
        playsInline
        loop
        preload="metadata"
        className="h-full w-full bg-black object-contain"
      />
    );
  }
  return (
    <BlurImage
      src={media.url}
      blurhash={media.blurhash}
      alt={alt}
      // Letterbox bars around contained media are black, like a photo viewer.
      className={cn("h-full w-full", fit === "contain" && "bg-black dark:bg-black")}
      imgClassName={fit === "cover" ? "object-cover" : "object-contain"}
    />
  );
}

/** Square grid tile for profile / explore grids. */
export function Thumb({ media, alt }: { media: Media | undefined; alt: string }) {
  if (!media) return <div className="aspect-square bg-neutral-100 dark:bg-neutral-900" />;
  if (media.status !== "ready" || !media.thumbUrl) {
    return (
      <div className="aspect-square">
        <Pending failed={media.status === "failed"} />
      </div>
    );
  }
  return (
    <div className="relative aspect-square">
      <BlurImage
        src={media.thumbUrl}
        blurhash={media.blurhash}
        alt={alt}
        className="h-full w-full"
        imgClassName="object-cover"
      />
      {media.kind === "video" && (
        <Play className="absolute top-2 right-2 h-5 w-5 fill-white text-white drop-shadow" />
      )}
    </div>
  );
}

/**
 * Swipeable carousel using native CSS scroll-snap: touch swiping and
 * momentum come for free, arrows and dots sync with the scroll position.
 */
export function Carousel({
  items,
  alt,
  aspect,
  className,
}: {
  items: Media[];
  alt: string;
  aspect: number;
  className?: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const go = (i: number) =>
    track.current?.scrollTo({ left: i * track.current.clientWidth, behavior: "smooth" });
  const onScroll = () => {
    const el = track.current;
    if (el) setIndex(Math.round(el.scrollLeft / el.clientWidth));
  };
  // Aspect ratio via a CSS variable so callers can override it with classes.
  const style = useMemo(() => ({ "--ar": String(aspect) }) as React.CSSProperties, [aspect]);

  return (
    <div className={cn("relative aspect-(--ar) bg-black", className)} style={style}>
      <div
        ref={track}
        onScroll={onScroll}
        className="scrollbar-none flex h-full snap-x snap-mandatory overflow-x-auto"
      >
        {items.map((m, i) => (
          <div key={m.id} className="h-full w-full shrink-0 snap-center" aria-hidden={i !== index}>
            <MediaView media={m} alt={`${alt} (${i + 1} of ${items.length})`} />
          </div>
        ))}
      </div>
      {items.length > 1 && (
        <>
          {index > 0 && (
            <button
              aria-label="Previous"
              onClick={() => go(index - 1)}
              className="absolute top-1/2 left-2 -translate-y-1/2 rounded-full bg-white/80 px-2 py-0.5 text-lg text-neutral-800 shadow"
            >
              ‹
            </button>
          )}
          {index < items.length - 1 && (
            <button
              aria-label="Next"
              onClick={() => go(index + 1)}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full bg-white/80 px-2 py-0.5 text-lg text-neutral-800 shadow"
            >
              ›
            </button>
          )}
          <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1">
            {items.map((m, i) => (
              <span
                key={m.id}
                className={cn("h-1.5 w-1.5 rounded-full", i === index ? "bg-white" : "bg-white/50")}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Aspect ratio of a post: from its first item, clamped like Instagram (4:5 to 1.91:1). */
export function postAspect(items: Media[]): number {
  const first = items[0];
  if (!first?.width || !first.height) return 1;
  return Math.min(1.91, Math.max(0.8, first.width / first.height));
}
