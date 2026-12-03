"use client";

import { ChevronDown, HeartPulse, Inbox, Mail, Phone } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { EnquiryThread, type ThreadMessage } from "@/components/business/enquiry-thread";
import { ENQUIRY_STATUS_TONES } from "@/components/business/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ENQUIRY_STATUS_LABELS } from "@/shared/schemas/business";

type Status = keyof typeof ENQUIRY_STATUS_LABELS;
type Enquiry = {
  id: string;
  userName: string;
  serviceTitle: string | null;
  message: string;
  preferredTime: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  healthNotes: string | null;
  status: Status;
  thread: ThreadMessage[];
  createdAt: string;
};

export function EnquiryInbox({
  enquiries,
  canReply,
  status,
  filters,
  openId,
}: {
  enquiries: Enquiry[];
  canReply: boolean;
  status: Status | null;
  filters: { key: Status; label: string }[];
  openId: string | null;
}) {
  const [open, setOpen] = useState<string | null>(openId ?? (enquiries.length === 1 ? enquiries[0]!.id : null));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5" role="navigation" aria-label="Filter enquiries">
        {[{ key: null, label: "All" }, ...filters].map((f) => (
          <Link
            key={f.key ?? "all"}
            href={f.key ? `/partner/enquiries?status=${f.key}` : "/partner/enquiries"}
            aria-current={status === f.key ? "page" : undefined}
            className={cn("rounded-full border px-3 py-1 text-[13px] font-medium", status === f.key ? "border-lime bg-lime-soft text-lime" : "border-line text-ink-muted hover:text-ink")}
          >
            {f.label}
          </Link>
        ))}
      </div>
      {!canReply && (
        <p className="rounded-xl border border-line bg-raised px-4 py-2.5 text-[13px] text-ink-muted">You can read enquiries, but replies are switched off until your profile is verified and active.</p>
      )}
      {enquiries.length === 0 ? (
        <Card>
          <EmptyState icon={Inbox} title={status ? `No ${ENQUIRY_STATUS_LABELS[status].toLowerCase()} enquiries` : "No enquiries yet"} description="When a member contacts you from Discover, it shows up here." />
        </Card>
      ) : (
        <ul className="space-y-2">
          {enquiries.map((e) => (
            <EnquiryRow key={e.id} e={e} open={open === e.id} onToggle={() => setOpen(open === e.id ? null : e.id)} canReply={canReply} />
          ))}
        </ul>
      )}
    </div>
  );
}

function EnquiryRow({ e, open, onToggle, canReply }: { e: Enquiry; open: boolean; onToggle: () => void; canReply: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"booked" | "closed" | null>(null);
  const active = e.status === "new" || e.status === "responded" || e.status === "booked";

  async function setStatus(status: "booked" | "closed") {
    setBusy(status);
    try {
      await api(`/business/enquiries/${e.id}/status`, { body: { status } });
      toast.success(status === "booked" ? "Marked as booked" : "Enquiry closed");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className="overflow-hidden rounded-2xl border border-line bg-panel">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-raised">
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-medium">{e.userName}</span>
            {e.healthNotes && <HeartPulse className="size-3.5 shrink-0 text-coral" aria-label="Includes health notes" />}
          </span>
          <span className="block truncate text-[12.5px] text-ink-muted">{e.serviceTitle ?? "General enquiry"} · {e.message}</span>
        </span>
        <Badge tone={ENQUIRY_STATUS_TONES[e.status]}>{ENQUIRY_STATUS_LABELS[e.status]}</Badge>
        <ChevronDown className={cn("size-4 shrink-0 text-ink-subtle transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="space-y-4 border-t border-line px-4 py-4">
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-[12px] text-ink-subtle">Service</dt>
              <dd>{e.serviceTitle ?? "General enquiry"}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-ink-subtle">Preferred time</dt>
              <dd>{e.preferredTime ?? "Not given"}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-ink-subtle">Contact shared</dt>
              <dd className="space-y-0.5">
                {e.contactPhone && (
                  <a className="flex items-center gap-1.5 text-lime hover:underline" href={`tel:${e.contactPhone}`}>
                    <Phone className="size-3.5" /> {e.contactPhone}
                  </a>
                )}
                {e.contactEmail && (
                  <a className="flex items-center gap-1.5 text-lime hover:underline" href={`mailto:${e.contactEmail}`}>
                    <Mail className="size-3.5" /> {e.contactEmail}
                  </a>
                )}
                {!e.contactPhone && !e.contactEmail && <span className="text-ink-muted">Reply here only</span>}
              </dd>
            </div>
          </dl>
          {e.healthNotes && (
            <div className="rounded-xl border border-coral/30 bg-coral-soft px-3.5 py-2.5 text-sm">
              <div className="text-[12px] font-medium text-ink-muted">Health notes, shared with the member&apos;s consent for this enquiry only</div>
              <p className="mt-1 whitespace-pre-wrap">{e.healthNotes}</p>
            </div>
          )}
          <EnquiryThread
            viewer="partner"
            opening={{ name: e.userName, text: e.message, at: e.createdAt }}
            thread={e.thread}
            replyPath={`/business/enquiries/${e.id}/reply`}
            canReply={canReply && active}
            closedReason={!active ? `This enquiry is ${ENQUIRY_STATUS_LABELS[e.status].toLowerCase()}.` : null}
          />
          {active && (
            <div className="flex flex-wrap justify-end gap-2">
              {e.status !== "booked" && (
                <Button size="sm" variant="secondary" loading={busy === "booked"} onClick={() => void setStatus("booked")}>
                  Mark booked
                </Button>
              )}
              <Button size="sm" variant="ghost" loading={busy === "closed"} onClick={() => void setStatus("closed")}>
                Close enquiry
              </Button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}
