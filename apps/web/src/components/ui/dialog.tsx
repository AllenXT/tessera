import * as D from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Accessible modal (focus trap, Escape, aria) built on Radix. */
export function Dialog({
  open,
  onOpenChange,
  title,
  children,
  className,
  hideTitle,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  className?: string;
  hideTitle?: boolean;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-black/65 data-[state=open]:animate-in" />
        <D.Close
          aria-label="Close"
          className="fixed top-4 right-4 z-50 rounded-full p-1 text-white hover:bg-white/10"
        >
          <X className="h-7 w-7" />
        </D.Close>
        <D.Content
          aria-describedby={undefined}
          className={cn(
            "fixed top-1/2 left-1/2 z-50 max-h-[92vh] w-[min(92vw,32rem)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-xl bg-white shadow-2xl focus:outline-none dark:bg-neutral-900",
            className,
          )}
        >
          <D.Title
            className={cn(
              "border-b border-neutral-200 py-2.5 text-center font-semibold dark:border-neutral-800",
              hideTitle && "sr-only",
            )}
          >
            {title}
          </D.Title>
          {children}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
