"use client";

import { ArrowDownLeft, ArrowRightLeft, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/states";
import { api, ApiError, errorMessage } from "@/lib/api";
import { addDays, formatDate, formatDateTime } from "@/shared/dates";
import { formatINR } from "@/shared/money";
import { TRANSFER_CATEGORY_INFO, type TransferDataCategory, type TransferStatus } from "@/shared/schemas/transfer";

type Decision = { approved: boolean; note: string | null; byName: string };
export type BoardTransfer = {
  id: string;
  direction: "incoming" | "outgoing";
  status: TransferStatus;
  statusLabel: string;
  memberName: string;
  memberId: string | null;
  fromGym: { name: string };
  toGym: { name: string };
  reason: string | null;
  duesPaise: number;
  fromDecision: Decision | null;
  toDecision: (Decision & { planName: string | null; startDate: string | null }) | null;
  consent: { categories: TransferDataCategory[] } | null;
  createdAt: string;
  expiresAt: string;
  completedAt: string | null;
};
type Plan = { id: string; name: string; pricePaise: number; admissionFeePaise: number };

const TONE: Record<TransferStatus, BadgeTone> = {
  pending_current_gym: "warning",
  pending_destination_gym: "warning",
  pending_member_consent: "info",
  completed: "success",
  rejected: "danger",
  cancelled: "neutral",
  expired: "neutral",
};
/** Labels written for the gym, not the member. */
const STAFF_LABEL: Record<TransferStatus, string> = {
  pending_current_gym: "Needs current gym",
  pending_destination_gym: "Needs new gym",
  pending_member_consent: "Waiting for member",
  completed: "Completed",
  rejected: "Declined",
  cancelled: "Cancelled by member",
  expired: "Expired",
};

export function TransferBoard({
  gymName,
  canDecide,
  today,
  plans,
  outgoing,
  incoming,
}: {
  gymName: string;
  canDecide: boolean;
  today: string;
  plans: Plan[];
  outgoing: BoardTransfer[];
  incoming: BoardTransfer[];
}) {
  const [deciding, setDeciding] = useState<{ t: BoardTransfer; approve: boolean } | null>(null);
  const needsUs = (t: BoardTransfer) =>
    (t.direction === "outgoing" && t.status === "pending_current_gym") || (t.direction === "incoming" && t.status === "pending_destination_gym");
  const all = [...incoming, ...outgoing].sort((a, b) => Number(needsUs(b)) - Number(needsUs(a)) || b.createdAt.localeCompare(a.createdAt));
  const waiting = all.filter(needsUs);
  const rest = all.filter((t) => !needsUs(t));

  if (all.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={ArrowRightLeft}
          title="No transfers yet"
          description={`When a member asks to move to or from ${gymName}, the request shows up here for approval.`}
        />
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="Needs your decision" description={waiting.length ? `${waiting.length} waiting` : "You're all caught up."} />
        {waiting.length > 0 && (
          <ul className="divide-y divide-line">
            {waiting.map((t) => (
              <Row key={t.id} t={t}>
                {canDecide ? (
                  <div className="flex shrink-0 gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setDeciding({ t, approve: false })}>
                      Decline
                    </Button>
                    <Button size="sm" onClick={() => setDeciding({ t, approve: true })}>
                      {t.direction === "outgoing" ? "Release" : "Accept"}
                    </Button>
                  </div>
                ) : (
                  <span className="text-[12.5px] text-ink-subtle">An owner or manager decides</span>
                )}
              </Row>
            ))}
          </ul>
        )}
      </Card>

      {rest.length > 0 && (
        <Card>
          <CardHeader title="All transfers" />
          <ul className="divide-y divide-line">
            {rest.map((t) => (
              <Row key={t.id} t={t} />
            ))}
          </ul>
        </Card>
      )}

      {deciding && <DecisionDialog key={deciding.t.id + deciding.approve} {...deciding} plans={plans} today={today} onClose={() => setDeciding(null)} />}
    </div>
  );
}

function Row({ t, children }: { t: BoardTransfer; children?: React.ReactNode }) {
  const out = t.direction === "outgoing";
  const note = t.status === "rejected" ? (t.toDecision && !t.toDecision.approved ? t.toDecision.note : t.fromDecision?.note) : null;
  return (
    <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 gap-3">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-raised text-ink-muted" aria-label={out ? "Leaving" : "Joining"}>
          {out ? <ArrowUpRight className="size-4" /> : <ArrowDownLeft className="size-4" />}
        </span>
        <div className="min-w-0 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            {t.memberId ? (
              <Link href={`/members/${t.memberId}`} className="font-medium hover:underline">
                {t.memberName}
              </Link>
            ) : (
              <span className="font-medium">{t.memberName}</span>
            )}
            <Badge tone={TONE[t.status]}>{STAFF_LABEL[t.status]}</Badge>
          </div>
          <div className="text-[12.5px] text-ink-muted">
            {out ? `To ${t.toGym.name}` : `From ${t.fromGym.name}`} · requested {formatDateTime(t.createdAt)}
            {(t.status === "pending_current_gym" || t.status === "pending_destination_gym") && ` · expires ${formatDate(t.expiresAt.slice(0, 10))}`}
          </div>
          {t.reason && <div className="mt-1 text-[12.5px] text-ink-muted">Reason: “{t.reason}”</div>}
          {out && t.duesPaise > 0 && <div className="mt-1 text-[12.5px] font-medium text-warning">{formatINR(t.duesPaise)} due at your gym</div>}
          {note && <div className="mt-1 text-[12.5px] text-ink-muted">Note: “{note}”</div>}
          {t.status === "completed" && t.consent && !out && (
            <div className="mt-1 text-[12.5px] text-ink-subtle">Shared: {t.consent.categories.map((c) => TRANSFER_CATEGORY_INFO[c].label).join(", ")}</div>
          )}
        </div>
      </div>
      {children}
    </li>
  );
}

function DecisionDialog({ t, approve, plans, today, onClose }: { t: BoardTransfer; approve: boolean; plans: Plan[]; today: string; onClose: () => void }) {
  const router = useRouter();
  const incoming = t.direction === "incoming";
  const [note, setNote] = useState("");
  const [planId, setPlanId] = useState(plans[0]?.id ?? "");
  const [startDate, setStartDate] = useState(today);
  const [chargeAdmission, setChargeAdmission] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const plan = plans.find((p) => p.id === planId);

  async function submit() {
    setSaving(true);
    setError(null);
    setFieldErrors({});
    try {
      await api(`/transfers/${t.id}/decision`, {
        body: {
          approve,
          note,
          ...(incoming && approve ? { planId: planId || null, startDate: startDate || null, chargeAdmission } : {}),
        },
      });
      toast.success(approve ? (incoming ? `Accepted ${t.memberName}. They'll confirm in the app.` : `Released ${t.memberName} to ${t.toGym.name}`) : "Transfer declined");
      onClose();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) setFieldErrors(err.fieldErrors);
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  const title = approve ? (incoming ? `Accept ${t.memberName}` : `Release ${t.memberName}`) : `Decline ${t.memberName}'s transfer`;
  const description = approve
    ? incoming
      ? `Coming from ${t.fromGym.name}. Choose how their membership here starts; they confirm in the app.`
      : `${t.toGym.name} reviews the request next. Your records, payments and dues stay with your gym.`
    : "The member sees your note.";

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Back
          </Button>
          <Button variant={approve ? "primary" : "danger"} loading={saving} onClick={() => void submit()}>
            {approve ? (incoming ? "Accept" : "Release") : "Decline"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {!incoming && approve && t.duesPaise > 0 && (
          <p className="rounded-xl border border-warning/30 bg-warning/8 px-3.5 py-2.5 text-[13px] text-warning">
            {formatINR(t.duesPaise)} is due. It stays on your books after the transfer; decline with a note if you want it cleared first.
          </p>
        )}
        {incoming && approve && (
          <>
            <Field label="Membership plan" htmlFor="tr-plan" hint={plans.length ? "Created unpaid; collect payment at the front desk." : "No active plans yet: the front desk sells one after the move."} error={fieldErrors.planId}>
              <Select id="tr-plan" value={planId} onChange={(e) => setPlanId(e.target.value)}>
                <option value="">Decide later at the front desk</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {formatINR(p.pricePaise)}
                  </option>
                ))}
              </Select>
            </Field>
            {planId && (
              <>
                <Field label="Start date" htmlFor="tr-start" error={fieldErrors.startDate}>
                  <Input id="tr-start" type="date" min={today} max={addDays(today, 90)} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                </Field>
                {plan && plan.admissionFeePaise > 0 && (
                  <Checkbox checked={chargeAdmission} onChange={(e) => setChargeAdmission(e.target.checked)} label={`Charge the admission fee (${formatINR(plan.admissionFeePaise)})`} />
                )}
              </>
            )}
          </>
        )}
        <Field label={approve ? "Note to the member (optional)" : "Reason"} htmlFor="tr-note" required={!approve} error={fieldErrors.note}>
          <Textarea id="tr-note" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={approve ? "" : "For example: please clear your dues first"} />
        </Field>
        <FormError message={error && !Object.keys(fieldErrors).length ? error : null} />
      </div>
    </Dialog>
  );
}
