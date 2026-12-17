import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export const Spinner = ({ className }: { className?: string }) => (
  <LoaderCircle
    aria-label="Loading"
    className={cn("h-6 w-6 animate-spin text-neutral-400", className)}
  />
);

export const PageSpinner = () => (
  <div className="flex justify-center py-16">
    <Spinner />
  </div>
);
