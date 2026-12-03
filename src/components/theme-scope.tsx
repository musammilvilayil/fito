"use client";

import { useLayoutEffect, type ReactNode } from "react";
import { cn } from "@/lib/cn";

import type { Theme } from "@/shared/theme";

export type { Theme };

/**
 * Applies a workspace theme. The wrapper themes the server-rendered page;
 * the html element is synced too so dialogs, menus and toasts (rendered in
 * portals outside the wrapper) and the page background match.
 */
export function ThemeScope({ theme, className, children }: { theme: Theme; className?: string; children: ReactNode }) {
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  return (
    <div data-theme={theme} className={cn("min-h-dvh bg-canvas text-ink", className)}>
      {children}
    </div>
  );
}
