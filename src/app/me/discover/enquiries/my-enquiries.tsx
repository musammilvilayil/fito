"use client";

import { ChevronDown, MessagesSquare } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { EnquiryThread, type ThreadMessage } from "@/components/business/enquiry-thread";
import { ENQUIRY_STATUS_TONES } from "@/components/business/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/states";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ENQUIRY_STATUS_LABELS } from "@/shared/schemas/business";

type Enquiry = {
  id: string;
  partnerId: string;
  partnerName: string;
  serviceTitle: string | null;
  message: string;
  sharedPhone: boolean;
  sharedEmail: boolean;
  sharedHealth: boolean;
  status: keyof typeof ENQUIRY_STATUS_LABELS;
  thread: ThreadMessage[];
  createdAt: string;
  myName: string;
};

export function MyEnquiries({ enquiries }: { enquiries: Enquiry[] }) {
  const [open, setOpen] = useState<string | null>(enquiries[0]?.id ?? null);
  if (enquiries.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={MessagesSquare}
          title="No enquiries yet"
          description="Find a verified nutritionist, physio or coach and send them a question."
          action={
            <Button asChild>
              <Link href="/me/discover">Browse providers</Link>
            </Button>
          }
        />
      </Card>
    );
  }
  return (
    <ul className="space-y-2">
      {enquiries.map((e) => (
        <Row key={e.id} e={e} open={open === e.id} onToggle={() => setOpen(open === e.id ? null : e.id)} />
      ))}
    </ul>
  );
}

function Row({ e, open, onToggle }: { e: Enquiry; open: boolean; onToggle: () => void }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const active = e.status === "new" || e.status === "responded" || e.status === "booked";
  const unreadReply = e.thread.at(-1)?.from === "partner" && active;
  const shared = [e.sharedPhone && "phone", e.sharedEmail && "email", e.sharedHealth && "health notes"].filter(Boolean).join(", ");

  async function cancel() {
    setCancelling(true);
    try {
      await api(`/me/enquiries/${e.id}/cancel`, { method: "POST" });
      toast.success("Enquiry cancelled");
      setConfirming(false);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setCancelling(false);
    }
  }

  return (
    <li className="overflow-hidden rounded-2xl border border-line bg-surface">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-raised">
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-medium">{e.partnerName}</span>
            {unreadReply && <span className="size-2 shrink-0 rounded-full bg-lime" aria-label="New reply" />}
          </span>
          <span className="block truncate text-[12.5px] text-ink-muted">{e.serviceTitle ?? "General question"}</span>
        </span>
        <Badge tone={ENQUIRY_STATUS_TONES[e.status]}>{ENQUIRY_STATUS_LABELS[e.status]}</Badge>
        <ChevronDown className={cn("size-4 shrink-0 text-ink-subtle transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="space-y-3 border-t border-line px-4 py-4">
          <p className="text-[12.5px] text-ink-subtle">You shared: {shared || "nothing besides your name"}.</p>
          <EnquiryThread
            viewer="member"
            opening={{ name: e.myName, text: e.message, at: e.createdAt }}
            thread={e.thread}
            replyPath={`/me/enquiries/${e.id}/reply`}
            canReply={active}
            closedReason={!active ? `This enquiry is ${ENQUIRY_STATUS_LABELS[e.status].toLowerCase()}.` : null}
          />
          <div className="flex flex-wrap justify-between gap-2">
            <Button asChild size="sm" variant="ghost">
              <Link href={`/me/discover/${e.partnerId}`}>View provider</Link>
            </Button>
            {active && (
              <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>
                Cancel enquiry
              </Button>
            )}
          </div>
        </div>
      )}
      <Dialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Cancel this enquiry?"
        description={`${e.partnerName} won't be able to reply any more. Contact details you already shared stay with them.`}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Keep it
            </Button>
            <Button variant="danger" loading={cancelling} onClick={() => void cancel()}>
              Cancel enquiry
            </Button>
          </>
        }
      >
        <span />
      </Dialog>
    </li>
  );
}
