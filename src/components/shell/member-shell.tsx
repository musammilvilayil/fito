"use client";

import { ArrowRightLeft, Bell, Check, Compass, Dumbbell, HeartHandshake, Home, KeyRound, Users2, LineChart, LogOut, Sparkles, UserRound, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { Logo } from "@/components/brand";
import { OfflineBanner } from "@/components/states/route-error";
import { ThemeScope } from "@/components/theme-scope";
import { Avatar } from "@/components/ui/page";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "@/components/ui/menu";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { DemoBadge } from "./staff-shell";
import { WorkspaceMenuItems, type Workspaces } from "./workspace-switch";

const TABS: { href: string; label: string; icon: LucideIcon; exact?: boolean }[] = [
  { href: "/me", label: "Home", icon: Home, exact: true },
  { href: "/me/workouts", label: "Workout", icon: Dumbbell },
  { href: "/me/discover", label: "Discover", icon: Compass },
  { href: "/me/partners", label: "Partners", icon: HeartHandshake },
  { href: "/me/profile", label: "Profile", icon: UserRound },
];

export type MemberShellGym = { gymId: string; gymName: string; roleLabel: string };

export function MemberShell({
  demo = false,
  gymName,
  gymId,
  userName,
  unread,
  gyms,
  workspaces,
  askAvailable,
  children,
}: {
  workspaces: Workspaces;
  askAvailable: boolean;
  gymName: string;
  gymId: string;
  userName: string;
  unread: number;
  gyms: MemberShellGym[];
  demo?: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const isActive = (t: (typeof TABS)[number]) => (t.exact ? pathname === t.href : pathname === t.href || pathname.startsWith(`${t.href}/`));

  async function switchGym(id: string) {
    try {
      await api("/auth/switch-gym", { body: { gymId: id } });
      router.push("/go");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function signOut() {
    const r = await api<{ remaining: number }>("/auth/logout", { method: "POST" }).catch(() => ({ remaining: 0 }));
    // Other people still signed in on this device pick their account (and PIN) themselves.
    router.replace(r.remaining > 0 ? "/accounts" : "/login");
    router.refresh();
  }

  return (
    <ThemeScope theme="dark" className="pb-[calc(84px+env(safe-area-inset-bottom))] md:pb-10">
      <OfflineBanner />
      <header className="sticky top-0 z-30 border-b border-line bg-canvas">
        <div className="mx-auto flex h-16 max-w-3xl items-center gap-3 px-4 sm:px-6">
          <Logo href="/me" size="sm" />
          <span className="min-w-0 flex-1 truncate border-l border-line pl-3 text-[13px] text-ink-muted">{gymName}</span>
          {demo && <DemoBadge short className="sm:hidden" />}
          {demo && <DemoBadge className="hidden sm:inline-flex" />}
          {askAvailable && (
            <Link
              href="/me/assistant"
              aria-label="Ask FITO"
              aria-current={pathname.startsWith("/me/assistant") ? "page" : undefined}
              className="grid size-9 place-items-center rounded-full text-ink-muted hover:bg-raised hover:text-ink aria-[current=page]:text-lime"
            >
              <Sparkles className="size-[18px]" />
            </Link>
          )}
          <Link
            href="/me#updates"
            aria-label={unread ? `Updates (${unread} unread)` : "Updates"}
            className="relative grid size-9 place-items-center rounded-full text-ink-muted hover:bg-hover hover:text-ink"
          >
            <Bell className="size-[18px]" />
            {unread > 0 && (
              <span className="tabular absolute right-0.5 top-0.5 grid min-w-4 place-items-center rounded-full bg-lime px-1 text-[10px] font-bold leading-4 text-lime-ink">
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </Link>
          <Menu
            align="end"
            trigger={
              <button className="rounded-full" aria-label="Account menu">
                <Avatar name={userName} size={32} />
              </button>
            }
          >
            <MenuLabel>{userName}</MenuLabel>
            {gyms.length > 1 && <MenuLabel>Switch workspace</MenuLabel>}
            {gyms.length > 1 &&
              gyms.map((g) => (
                <MenuItem key={g.gymId} onSelect={() => g.gymId !== gymId && void switchGym(g.gymId)}>
                  <span className="flex-1 truncate">{g.gymName}</span>
                  <span className="text-[11px] text-ink-subtle">{g.roleLabel}</span>
                  {g.gymId === gymId && <Check className="text-lime" />}
                </MenuItem>
              ))}
            <MenuItem onSelect={() => router.push("/me/progress")}>
              <LineChart /> Progress
            </MenuItem>
            <MenuItem onSelect={() => router.push("/me/profile/transfer")}>
              <ArrowRightLeft /> Move to another gym
            </MenuItem>
            <WorkspaceMenuItems current="gym" workspaces={workspaces} />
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
        <nav aria-label="Member" className="mx-auto hidden max-w-3xl gap-1.5 px-6 pb-3 md:flex">
          {TABS.map((t) => (
            <Link
              key={t.href}
              href={t.href}
              aria-current={isActive(t) ? "page" : undefined}
              className={cn(
                "rounded-full px-4 py-1.5 text-[13.5px] font-medium transition-colors",
                isActive(t) ? "bg-lime font-semibold text-lime-ink" : "text-ink-muted hover:bg-hover hover:text-ink",
              )}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-10">{children}</main>

      <nav
        aria-label="Member tabs"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-canvas pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <ul className="mx-auto grid max-w-md grid-cols-5 px-1.5 pt-1.5 pb-1">
          {TABS.map((t) => {
            const active = isActive(t);
            return (
              <li key={t.href}>
                <Link
                  href={t.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex h-[56px] flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium transition-colors",
                    active ? "text-lime" : "text-ink-subtle hover:text-ink-muted",
                  )}
                >
                  {active && <span className="absolute top-0 h-0.5 w-7 rounded-full bg-lime" aria-hidden />}
                  <t.icon className="size-5" aria-hidden />
                  {t.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </ThemeScope>
  );
}
