"use client";

import { Megaphone, Pin, PinOff, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { AUDIENCE_LABELS } from "@/shared/schemas/announcement";

export type AnnouncementItem = {
  id: string;
  title: string;
  body: string;
  audience: keyof typeof AUDIENCE_LABELS;
  pinned: boolean;
  createdByName: string;
  createdAt: string;
  expiresAt: string | null;
};

const when = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });

/** Announcements, with pin/remove controls for people who can manage them. */
export function AnnouncementList({ items, canManage, compact = false }: { items: AnnouncementItem[]; canManage: boolean; compact?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  async function act(key: string, fn: () => Promise<unknown>, done: string) {
    setBusy(key);
    try {
      await fn();
      toast.success(done);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <ul className={cn("divide-y divide-line", !compact && "overflow-hidden rounded-2xl border border-line bg-panel")}>
      {items.map((a) => (
        <li key={a.id} className={cn("flex gap-3", compact ? "px-5 py-3" : "px-4 py-3.5")}>
          <span className={cn("mt-0.5 grid size-8 shrink-0 place-items-center rounded-full", a.pinned ? "bg-lime-soft text-lime" : "bg-raised text-ink-subtle")} aria-hidden>
            {a.pinned ? <Pin className="size-4" /> : <Megaphone className="size-4" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{a.title}</span>
              {canManage && a.audience !== "everyone" && <Badge>{AUDIENCE_LABELS[a.audience]}</Badge>}
            </div>
            <p className="mt-0.5 whitespace-pre-wrap text-sm text-ink-muted">{a.body}</p>
            <p className="mt-1 text-[12px] text-ink-subtle">
              {a.createdByName} · {when(a.createdAt)}
              {a.expiresAt ? ` · until ${when(new Date(new Date(a.expiresAt).getTime() - 1).toISOString())}` : ""}
            </p>
          </div>
          {canManage && (
            <div className="flex shrink-0 items-start gap-1">
              <Button
                size="icon"
                variant="ghost"
                aria-label={a.pinned ? `Unpin ${a.title}` : `Pin ${a.title}`}
                loading={busy === `pin:${a.id}`}
                onClick={() => void act(`pin:${a.id}`, () => api(`/announcements/${a.id}`, { method: "PATCH", body: { pinned: !a.pinned } }), a.pinned ? "Unpinned" : "Pinned to the top")}
              >
                {a.pinned ? <PinOff /> : <Pin />}
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Remove ${a.title}`}
                loading={busy === `rm:${a.id}`}
                onClick={() => void act(`rm:${a.id}`, () => api(`/announcements/${a.id}`, { method: "DELETE" }), "Announcement removed")}
              >
                <Trash2 />
              </Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
