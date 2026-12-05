"use client";

import { Flag } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Stars } from "@/components/business/stars";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api";

type Review = { id: string; userName: string; rating: number; text: string | null; status: "published" | "hidden"; reported: boolean; createdAt: string };

export function ReviewList({ reviews }: { reviews: Review[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  async function report(id: string) {
    setBusy(id);
    try {
      await api(`/business/reviews/${id}/report`, { method: "POST" });
      toast.success("Sent to the FITO team for review");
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
        <li key={r.id} className="flex gap-4 px-4 py-3.5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{r.userName}</span>
              <Stars rating={r.rating} />
              <span className="text-[12px] text-ink-subtle">{new Date(r.createdAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })}</span>
              {r.status === "hidden" && <Badge>Hidden by FITO</Badge>}
              {r.reported && <Badge tone="warning">Reported</Badge>}
            </div>
            {r.text && <p className="mt-1 whitespace-pre-wrap text-sm text-ink-muted">{r.text}</p>}
          </div>
          {r.status === "published" && !r.reported && (
            <Button size="sm" variant="ghost" loading={busy === r.id} onClick={() => void report(r.id)} aria-label={`Report review by ${r.userName}`}>
              <Flag /> Report
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
