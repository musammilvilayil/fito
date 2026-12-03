"use client";

import { Search, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { cn } from "@/lib/cn";

/** Search box that updates `?q=` in the URL (debounced) so results are server-rendered and shareable. */
export function SearchInput({ placeholder, className }: { placeholder: string; className?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [value, setValue] = useState(params.get("q") ?? "");
  const [pending, startTransition] = useTransition();
  useEffect(() => {
    // Only touch the URL when the text differs from it (also keeps Strict Mode's
    // double effect run from replacing the URL and cancelling a navigation).
    if (value.trim() === (params.get("q") ?? "")) return;
    const t = setTimeout(() => {
      const next = new URLSearchParams(params.toString());
      if (value.trim()) next.set("q", value.trim());
      else next.delete("q");
      next.delete("page");
      startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }));
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <div className={cn("relative", className)}>
      <Search className={cn("absolute left-3.5 top-1/2 size-4 -translate-y-1/2", pending ? "text-lime" : "text-ink-subtle")} aria-hidden />
      <input
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-10 w-full rounded-full border border-line-strong bg-panel pl-10 pr-9 text-sm text-ink placeholder:text-ink-subtle dark:border-line dark:bg-raised hover:border-line-strong focus:border-lime focus:outline-none focus:ring-4 focus:ring-lime/15 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          onClick={() => setValue("")}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-subtle hover:text-ink"
          aria-label="Clear search"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
