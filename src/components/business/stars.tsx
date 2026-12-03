import { Star } from "lucide-react";
import { cn } from "@/lib/cn";

/** Read-only star rating. */
export function Stars({ rating, className }: { rating: number; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)} role="img" aria-label={`${rating} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={cn("size-3.5", n <= Math.round(rating) ? "fill-current text-warning" : "text-line-strong")} aria-hidden />
      ))}
    </span>
  );
}
