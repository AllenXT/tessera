import { useEffect, useEffectEvent, useRef } from "react";

/** Calls onReach when the returned sentinel element scrolls into view. */
export function useInfiniteScroll(onReach: () => void, enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  // Always calls the latest onReach without re-creating the observer.
  const reach = useEffectEvent(onReach);
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    const io = new IntersectionObserver((entries) => entries[0]?.isIntersecting && reach(), {
      rootMargin: "800px", // start loading well before the end
    });
    io.observe(el);
    return () => io.disconnect();
  }, [enabled]);
  return ref;
}
