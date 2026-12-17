import { cn } from "@/lib/utils";

type Props = {
  src: string | null;
  name: string;
  size?: number;
  className?: string;
  ring?: boolean;
};

/** Profile picture, or a colored initial when the user has none. */
export function Avatar({ src, name, size = 32, className, ring }: Props) {
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800",
        ring && "ring-2 ring-white ring-offset-2 ring-offset-rose-500 dark:ring-black",
        className,
      )}
      style={{ width: size, height: size }}
    >
      {src ? (
        <img src={src} alt={`${name}'s profile picture`} className="h-full w-full object-cover" />
      ) : (
        <span
          aria-hidden
          className="flex h-full w-full items-center justify-center font-semibold text-white"
          style={{ background: `hsl(${hue} 60% 50%)`, fontSize: size * 0.42 }}
        >
          {name.charAt(0).toUpperCase()}
        </span>
      )}
    </span>
  );
}
