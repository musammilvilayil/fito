"use client";

import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/shared/dates";
import { REPORT_REASON_LABELS } from "@/shared/schemas/partners";

type Person = { id: string; name: string; code: string | null };
type Report = { id: string; reporter: Person; reported: Person; reason: keyof typeof REPORT_REASON_LABELS; details: string | null; status: "open" | "reviewed" | "dismissed"; createdAt: string };

export function ReportList({ reports }: { reports: Report[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  async function review(id: string, status: "reviewed" | "dismissed") {
    setBusy(id + status);
    try {
      await api(`/partner-reports/${id}`, { body: { status } });
      toast.success(status === "reviewed" ? "Marked as handled" : "Report dismissed");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (reports.length === 0) {
    return (
      <Card>
        <EmptyState icon={ShieldCheck} title="No reports" description="When a member reports someone from workout partners, it shows up here." />
      </Card>
    );
  }
  const who = (p: Person) => (
    <Link href={`/members/${p.id}`} className="font-medium hover:underline">
      {p.name}
      {p.code ? ` (${p.code})` : ""}
    </Link>
  );
  return (
    <Card>
      <ul className="divide-y divide-line">
        {reports.map((r) => (
          <li key={r.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                {who(r.reporter)} <span className="text-ink-muted">reported</span> {who(r.reported)}
                <Badge tone={r.status === "open" ? "warning" : "neutral"}>{r.status === "open" ? "Open" : r.status === "reviewed" ? "Handled" : "Dismissed"}</Badge>
              </div>
              <div className="text-[12.5px] text-ink-muted">
                {REPORT_REASON_LABELS[r.reason]} · {formatDateTime(r.createdAt)}
              </div>
              {r.details && <div className="mt-1 text-[13px]">“{r.details}”</div>}
            </div>
            {r.status === "open" && (
              <div className="flex shrink-0 gap-2">
                <Button size="sm" variant="ghost" loading={busy === r.id + "dismissed"} onClick={() => void review(r.id, "dismissed")}>
                  Dismiss
                </Button>
                <Button size="sm" loading={busy === r.id + "reviewed"} onClick={() => void review(r.id, "reviewed")}>
                  Mark handled
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
