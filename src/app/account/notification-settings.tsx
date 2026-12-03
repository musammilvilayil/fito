"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { NOTIFICATION_CATEGORIES, NOTIFICATION_CATEGORY_LABELS, type NotificationCategory } from "@/shared/notifications";

/** Turn notification categories on or off. Account and security notices always arrive. */
export function NotificationSettings({ initial }: { initial: Record<NotificationCategory, boolean> }) {
  const [prefs, setPrefs] = useState(initial);
  const [saving, setSaving] = useState<NotificationCategory | null>(null);

  async function toggle(cat: NotificationCategory) {
    const next = !prefs[cat];
    setSaving(cat);
    setPrefs((p) => ({ ...p, [cat]: next }));
    try {
      const r = await api<{ categories: Record<NotificationCategory, boolean> }>("/me/notification-prefs", { body: { categories: { [cat]: next } } });
      setPrefs(r.categories);
    } catch (err) {
      setPrefs((p) => ({ ...p, [cat]: !next }));
      toast.error(errorMessage(err));
    } finally {
      setSaving(null);
    }
  }

  return (
    <Card className="mb-6">
      <CardHeader title="Notifications" description="Choose what FITO tells you about in the app." />
      <CardBody className="pt-0">
        <ul className="divide-y divide-line">
          {NOTIFICATION_CATEGORIES.map((cat) => {
            const locked = cat === "account";
            const on = locked || prefs[cat];
            const { label, description } = NOTIFICATION_CATEGORY_LABELS[cat];
            return (
              <li key={cat} className="flex items-center gap-4 py-3">
                <div className="min-w-0 flex-1">
                  <div id={`notif-${cat}`} className="text-sm font-medium">
                    {label}
                  </div>
                  <div className="text-[12.5px] text-ink-muted">{description}</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-labelledby={`notif-${cat}`}
                  disabled={locked || saving === cat}
                  onClick={() => void toggle(cat)}
                  className={cn(
                    "relative h-6 w-10 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed",
                    on ? "bg-lime" : "bg-line-strong",
                    locked && "opacity-60",
                  )}
                >
                  <span className={cn("absolute top-0.5 size-5 rounded-full bg-white shadow transition-transform", on ? "translate-x-[18px]" : "translate-x-0.5")} aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      </CardBody>
    </Card>
  );
}
