"use client";

import { KeyRound, LogOut, Users2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "@/components/ui/menu";
import { OfflineBanner } from "@/components/states/route-error";
import { ThemeScope } from "@/components/theme-scope";
import { Avatar } from "@/components/ui/page";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { WorkspaceMenuItems, type Workspaces } from "./workspace-switch";

export type WorkspaceNavItem = { href: string; label: string; exact?: boolean; badge?: number };

/**
 * Shell for the business partner workspace and the FITO platform console:
 * a light, dense admin layout with top navigation.
 */
export function WorkspaceShell({
  kind,
  title,
  nav,
  userName,
  workspaces,
  children,
}: {
  kind: "partner" | "platform";
  title: string;
  nav: WorkspaceNavItem[];
  userName: string;
  workspaces: Workspaces;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const home = kind === "partner" ? "/partner" : "/platform";
  const isActive = (n: WorkspaceNavItem) => (n.exact ? pathname === n.href : pathname === n.href || pathname.startsWith(`${n.href}/`));

  async function signOut() {
    const r = await api<{ remaining: number }>("/auth/logout", { method: "POST" }).catch(() => ({ remaining: 0 }));
    router.replace(r.remaining > 0 ? "/accounts" : "/login");
    router.refresh();
  }

  return (
    <ThemeScope theme="light">
      <OfflineBanner />
      <header className="sticky top-0 z-30 border-b border-line bg-surface">
        <div className="mx-auto flex h-14 max-w-[1200px] items-center gap-3 px-4 sm:px-6">
          <Logo href={home} size="sm" />
          <span className="border-l border-line pl-3 text-[13px] font-medium text-ink-muted">{title}</span>
          <div className="flex-1" />
          <Menu
            align="end"
            trigger={
              <button className="flex items-center gap-2 rounded-full py-1 pl-1 pr-2 hover:bg-hover" aria-label="Account menu">
                <Avatar name={userName} size={30} />
                <span className="hidden max-w-[160px] truncate text-[13px] font-medium sm:block">{userName}</span>
              </button>
            }
          >
            <MenuLabel>{userName}</MenuLabel>
            <WorkspaceMenuItems current={kind} workspaces={workspaces} />
            <MenuSeparator />
            <MenuItem onSelect={() => router.push("/account")}>
              <KeyRound /> Account &amp; security
            </MenuItem>
            <MenuItem onSelect={() => router.push("/accounts")}>
              <Users2 /> Switch account
            </MenuItem>
            <MenuSeparator />
            <MenuItem onSelect={() => void signOut()} danger>
              <LogOut /> Sign out
            </MenuItem>
          </Menu>
        </div>
        {nav.length > 0 && (
          <nav aria-label={title} className="mx-auto flex max-w-[1200px] gap-1 overflow-x-auto px-3 sm:px-5">
            {nav.map((n) => {
              const active = isActive(n);
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 pb-3 pt-1.5 text-[13.5px] font-medium transition-colors",
                    active ? "text-ink after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-lime" : "text-ink-muted hover:text-ink",
                  )}
                >
                  {n.label}
                  {n.badge ? <span className="tabular rounded-full bg-lime px-1.5 text-[11px] font-semibold leading-[18px] text-lime-ink">{n.badge > 99 ? "99+" : n.badge}</span> : null}
                </Link>
              );
            })}
          </nav>
        )}
      </header>
      <main className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6 sm:py-8">{children}</main>
    </ThemeScope>
  );
}
