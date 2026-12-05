"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Stars } from "@/components/business/stars";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api";

type Review = { id: string; businessName: string; userName: string; rating: number; text: string | null; status: "published" | "hidden"; createdAt: string };

export function ModerationList({ reviews }: { reviews: Review[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  async function moderate(r: Review, status: "published" | "hidden") {
    setBusy(r.id + status);
    try {
      await api(`/platform/reviews/${r.id}`, { body: { status } });
      toast.success(status === "hidden" ? "Review hidden" : "Review kept and report cleared");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel">
      {reviews.map((r) => (
        <li key={r.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-start">
          <div className="min-w-0 flex-1 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{r.businessName}</span>
              <Stars rating={r.rating} />
              {r.status === "hidden" && <Badge>Hidden</Badge>}
            </div>
            <p className="text-[12.5px] text-ink-subtle">
              by {r.userName} · {new Date(r.createdAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })}
            </p>
            <p className="mt-1 whitespace-pre-wrap text-ink-muted">{r.text ?? "(No written review, rating only)"}</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button size="sm" variant="secondary" loading={busy === r.id + "published"} disabled={busy !== null} onClick={() => void moderate(r, "published")}>
              Keep
            </Button>
            <Button size="sm" variant="danger" loading={busy === r.id + "hidden"} disabled={busy !== null || r.status === "hidden"} onClick={() => void moderate(r, "hidden")}>
              Hide
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}
