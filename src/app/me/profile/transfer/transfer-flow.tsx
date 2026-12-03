"use client";

import { ArrowRight, Building2, Check, Circle, Loader2, MapPin, Search, ShieldAlert, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, FormError, Input, Textarea } from "@/components/ui/form";
import { api, ApiError, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDate, formatDateTime } from "@/shared/dates";
import { TRANSFER_CATEGORY_INFO, TRANSFER_DATA_CATEGORIES, type TransferDataCategory, type TransferStatus } from "@/shared/schemas/transfer";

type Decision = { approved: boolean; note: string | null; at: string | Date; byName: string };
export type TransferItem = {
  id: string;
  status: TransferStatus;
  statusLabel: string;
  fromGym: { id: string; name: string };
  toGym: { id: string; name: string };
  reason: string | null;
  fromDecision: Decision | null;
  toDecision: (Decision & { planName: string | null; startDate: string | null; chargeAdmission: boolean }) | null;
  consent: { categories: TransferDataCategory[] } | null;
  expiresAt: string;
  completedAt: string | null;
  createdAt: string;
};

type Gym = { id: string; name: string; city: string | null; state: string };

const OPEN: TransferStatus[] = ["pending_current_gym", "pending_destination_gym", "pending_member_consent"];
const TONE: Record<TransferStatus, BadgeTone> = {
  pending_current_gym: "warning",
  pending_destination_gym: "warning",
  pending_member_consent: "lime",
  completed: "success",
  rejected: "danger",
  cancelled: "neutral",
  expired: "neutral",
};

export function TransferFlow({ currentGym, duesLabel, transfers }: { currentGym: string; duesLabel: string | null; transfers: TransferItem[] }) {
  const open = transfers.find((t) => OPEN.includes(t.status)) ?? null;
  const past = transfers.filter((t) => t !== open);
  return (
    <div className="space-y-5">
      {open ? <OpenTransfer t={open} /> : <RequestForm currentGym={currentGym} duesLabel={duesLabel} />}
      {past.length > 0 && (
        <Card>
          <CardHeader title="Earlier requests" />
          <ul className="divide-y divide-line">
            {past.map((t) => (
              <li key={t.id} className="flex items-start gap-3 px-5 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">
                    {t.fromGym.name} <ArrowRight className="inline size-3.5 text-ink-subtle" aria-label="to" /> {t.toGym.name}
                  </div>
                  <div className="text-[12.5px] text-ink-subtle">
                    Requested {formatDateTime(t.createdAt)}
                    {declineNote(t) && ` · “${declineNote(t)}”`}
                  </div>
                </div>
                <Badge tone={TONE[t.status]}>{t.statusLabel}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function declineNote(t: TransferItem) {
  if (t.status !== "rejected") return null;
  return (t.toDecision && !t.toDecision.approved ? t.toDecision.note : t.fromDecision?.note) ?? null;
}

/* ------------------------------------------------------------ request */

function RequestForm({ currentGym, duesLabel }: { currentGym: string; duesLabel: string | null }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [gyms, setGyms] = useState<Gym[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Gym | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      api<{ gyms: Gym[] }>(`/me/transfers/destinations?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
        .then((d) => {
          setGyms(d.gyms);
          setLoadError(null);
        })
        .catch((err) => {
          if ((err as Error).name !== "AbortError") setLoadError(errorMessage(err));
        });
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  async function submit() {
    if (!chosen) return;
    setSaving(true);
    setError(null);
    try {
      await api("/me/transfers", { body: { toGymId: chosen.id, reason } });
      toast.success(`Request sent to ${currentGym}`);
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <>
      <Card>
        <CardHeader title="How a transfer works" />
        <CardBody className="pt-0">
          <ol className="space-y-2.5 text-sm">
            {[
              `${currentGym} reviews your request and releases you.`,
              "The new gym accepts you and chooses your plan and start date.",
              "You choose what to share with the new gym, and confirm.",
              `Your account moves. ${currentGym} keeps its records and receipts.`,
            ].map((s, i) => (
              <li key={s} className="flex gap-3">
                <span className="tabular grid size-6 shrink-0 place-items-center rounded-full bg-lime-soft text-[12px] font-semibold text-lime">{i + 1}</span>
                <span className="text-ink-muted">{s}</span>
              </li>
            ))}
          </ol>
          {duesLabel && (
            <p className="mt-4 rounded-xl border border-warning/30 bg-warning/8 px-3.5 py-2.5 text-[13px] text-warning">
              You have {duesLabel} due at {currentGym}. Dues stay with {currentGym} after a transfer, and they may ask you to clear them first.
            </p>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Choose your new gym" description="Only gyms that accept transfers in FITO are listed." />
        <CardBody className="space-y-4 pt-0">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" aria-hidden />
            <Input aria-label="Search gyms" className="pl-9" placeholder="Gym name or city" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {loadError ? (
            <FormError message={loadError} />
          ) : gyms === null ? (
            <div className="grid place-items-center py-6" role="status" aria-label="Loading gyms">
              <Loader2 className="size-5 animate-spin text-lime" />
            </div>
          ) : gyms.length === 0 ? (
            <p className="py-4 text-center text-sm text-ink-muted">No gyms found. Check the spelling, or ask the new gym whether it uses FITO.</p>
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line" role="radiogroup" aria-label="Gyms">
              {gyms.map((g) => {
                const selected = chosen?.id === g.id;
                return (
                  <li key={g.id}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setChosen(g)}
                      className={cn("flex w-full items-center gap-3 px-4 py-3 text-left transition-colors", selected ? "bg-lime-soft" : "hover:bg-raised")}
                    >
                      <Building2 className={cn("size-5 shrink-0", selected ? "text-lime" : "text-ink-subtle")} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{g.name}</span>
                        <span className="flex items-center gap-1 text-[12.5px] text-ink-subtle">
                          <MapPin className="size-3" aria-hidden /> {[g.city, g.state].filter(Boolean).join(", ")}
                        </span>
                      </span>
                      {selected ? <Check className="size-4 text-lime" aria-hidden /> : <Circle className="size-4 text-line-strong" aria-hidden />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <Field label="Reason (optional)" htmlFor="transfer-reason" hint="Both gyms see this.">
            <Textarea id="transfer-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: moving to Aluva for work" />
          </Field>
          <FormError message={error} />
          <Button className="w-full" disabled={!chosen} loading={saving} onClick={() => void submit()}>
            {chosen ? `Request transfer to ${chosen.name}` : "Choose a gym"}
          </Button>
        </CardBody>
      </Card>
    </>
  );
}

/* --------------------------------------------------------- in progress */

function OpenTransfer({ t }: { t: TransferItem }) {
  const router = useRouter();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  async function cancel() {
    setCancelling(true);
    try {
      await api(`/me/transfers/${t.id}/cancel`, { method: "POST" });
      toast.success("Transfer request cancelled");
      setCancelOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setCancelling(false);
    }
  }

  const steps = [
    { label: "Requested", done: true, note: t.reason },
    { label: `${t.fromGym.name} releases you`, done: Boolean(t.fromDecision?.approved), current: t.status === "pending_current_gym", note: t.fromDecision?.note ?? null },
    {
      label: `${t.toGym.name} accepts you`,
      done: Boolean(t.toDecision?.approved),
      current: t.status === "pending_destination_gym",
      note: t.toDecision?.note ?? null,
    },
    { label: "You choose what to share", done: false, current: t.status === "pending_member_consent", note: null },
  ];

  return (
    <>
      <Card>
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              {t.fromGym.name} <ArrowRight className="size-4 text-ink-subtle" aria-label="to" /> {t.toGym.name}
            </span>
          }
          description={`Requested ${formatDateTime(t.createdAt)} · open until ${formatDateTime(t.expiresAt)}`}
          action={<Badge tone={TONE[t.status]}>{t.statusLabel}</Badge>}
        />
        <CardBody className="pt-1">
          <ol className="space-y-3" aria-label="Transfer progress">
            {steps.map((s) => (
              <li key={s.label} className="flex gap-3">
                <span
                  className={cn(
                    "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border",
                    s.done ? "border-lime bg-lime text-lime-ink" : s.current ? "border-lime text-lime" : "border-line-strong text-ink-subtle",
                  )}
                  aria-hidden
                >
                  {s.done ? <Check className="size-3" /> : s.current ? <Loader2 className="size-3 animate-spin" /> : null}
                </span>
                <div className="min-w-0 text-sm">
                  <div className={cn(s.done || s.current ? "text-ink" : "text-ink-subtle", s.current && "font-medium")}>{s.label}</div>
                  {s.note && <div className="text-[12.5px] text-ink-muted">“{s.note}”</div>}
                </div>
              </li>
            ))}
          </ol>
          {t.status !== "pending_member_consent" && (
            <div className="mt-5 flex justify-end">
              <Button variant="ghost" size="sm" onClick={() => setCancelOpen(true)}>
                <X /> Cancel request
              </Button>
            </div>
          )}
        </CardBody>
      </Card>

      {t.status === "pending_member_consent" && t.toDecision && <ConsentForm t={t} onCancel={() => setCancelOpen(true)} />}

      <Dialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel this transfer?"
        description={`You'll stay a member of ${t.fromGym.name}. You can request a new transfer later.`}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCancelOpen(false)}>
              Keep it
            </Button>
            <Button variant="danger" loading={cancelling} onClick={() => void cancel()}>
              Cancel transfer
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-muted">Both gyms are told that you cancelled.</p>
      </Dialog>
    </>
  );
}

function ConsentForm({ t, onCancel }: { t: TransferItem; onCancel: () => void }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<TransferDataCategory>>(new Set(["profile", "fitness_profile", "workout_history", "progress"]));
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const d = t.toDecision!;

  function toggle(c: TransferDataCategory, on: boolean) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(c);
      else next.delete(c);
      return next;
    });
  }

  async function complete() {
    setSaving(true);
    setError(null);
    try {
      await api(`/me/transfers/${t.id}/consent`, { body: { categories: [...picked], confirm } });
      toast.success(`Welcome to ${t.toGym.name}`);
      router.replace("/go");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError && err.fieldErrors.confirm ? err.fieldErrors.confirm : errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader title={`${t.toGym.name} accepted you`} description="Check the terms, choose what to share, and confirm to finish." />
      <CardBody className="space-y-5 pt-0">
        <dl className="grid grid-cols-1 gap-3 rounded-2xl border border-line p-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-[12.5px] text-ink-subtle">Plan</dt>
            <dd>{d.planName ?? "Chosen at the front desk"}</dd>
          </div>
          <div>
            <dt className="text-[12.5px] text-ink-subtle">Starts</dt>
            <dd>{d.startDate ? formatDate(d.startDate) : "On the day you confirm"}</dd>
          </div>
          <div>
            <dt className="text-[12.5px] text-ink-subtle">Admission fee</dt>
            <dd>{d.planName ? (d.chargeAdmission ? "Charged" : "Waived") : "—"}</dd>
          </div>
        </dl>

        <fieldset className="space-y-3">
          <legend className="mb-2 text-[13px] font-medium text-ink-muted">Share with {t.toGym.name}</legend>
          {TRANSFER_DATA_CATEGORIES.map((c) => {
            const info = TRANSFER_CATEGORY_INFO[c];
            return (
              <div key={c} className="rounded-xl border border-line px-3.5 py-3">
                <Checkbox
                  checked={picked.has(c)}
                  disabled={info.required}
                  onChange={(e) => toggle(c, e.target.checked)}
                  label={
                    <span className="flex items-center gap-2 font-medium">
                      {info.label}
                      {info.required && <Badge>Required</Badge>}
                      {info.sensitive && (
                        <Badge tone="warning">
                          <ShieldAlert className="size-3" aria-hidden /> Sensitive
                        </Badge>
                      )}
                    </span>
                  }
                />
                <p className="mt-1 pl-[26px] text-[12.5px] text-ink-muted">{info.description}</p>
              </div>
            );
          })}
        </fieldset>

        <div className="space-y-2 rounded-2xl bg-raised p-4 text-[13px] text-ink-muted">
          <p>When you confirm:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Your access to {t.fromGym.name} ends, including check-in and its workout plans.</li>
            <li>{t.fromGym.name} keeps your payments, receipts and any dues on its own records.</li>
            <li>Plans you share arrive as history; a trainer at {t.toGym.name} approves any new plan.</li>
          </ul>
        </div>
        <Checkbox checked={confirm} onChange={(e) => setConfirm(e.target.checked)} label={`I want to move my membership to ${t.toGym.name}.`} />
        <FormError message={error} />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onCancel}>
            Cancel transfer
          </Button>
          <Button disabled={!confirm} loading={saving} onClick={() => void complete()}>
            Confirm and move
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}
