"use client";

import { AlertTriangle, Clock, PackageOpen } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError, Textarea } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/states";
import { api, ApiError, errorMessage } from "@/lib/api";
import { EQUIPMENT_GROUPS } from "@/shared/equipment-catalog";

type Item = {
  id: string;
  name: string;
  group: string;
  quantity: number;
  status: "available" | "out_of_service";
  outOfServiceReason: string | null;
  liveState: "available" | "in_use" | "queued" | "out_of_service";
  using: number;
  waiting: number;
  waitMinutes: number | null;
};
type Entry = { id: string; equipmentId: string; equipmentName: string; status: "waiting" | "using"; position: number; canStart: boolean; waitMinutes: number | null };
type Report = { id: string; equipmentName: string; status: "open" | "in_progress" | "resolved"; resolution: string | null; createdAt: string };

const REPORT_LABELS = { open: "Reported", in_progress: "Being fixed", resolved: "Fixed" } as const;

function LiveChip({ i }: { i: Item }) {
  if (i.liveState === "out_of_service") return <Badge tone="danger">Out of service</Badge>;
  if (i.liveState === "queued") return <Badge tone="warning">{i.waiting} waiting · ~{i.waitMinutes} min</Badge>;
  if (i.liveState === "in_use") return <Badge tone="info">All in use</Badge>;
  return <Badge tone="success">{i.quantity > 1 ? `${i.quantity - i.using} of ${i.quantity} free` : "Free"}</Badge>;
}

export function EquipmentFloor({ items, entry, reports }: { items: Item[]; entry: Entry | null; reports: Report[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [reporting, setReporting] = useState<Item | null>(null);
  const groups = EQUIPMENT_GROUPS.map((g) => ({ group: g, items: items.filter((i) => i.group === g) })).filter((g) => g.items.length);

  async function act(key: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(key);
    try {
      await fn();
      if (done) toast.success(done);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const join = (i: Item) =>
    act(`join:${i.id}`, async () => {
      const r = await api<{ status: "waiting" | "using"; position: number }>("/me/equipment-queue", { body: { equipmentId: i.id } });
      toast.success(r.status === "using" ? `${i.name} is yours. Tap Done when you finish.` : `You're number ${r.position} for ${i.name}. We'll tell you when it's free.`);
    });
  const update = (action: "start" | "finish" | "leave") =>
    act(`queue:${action}`, () => api(`/me/equipment-queue/${entry!.id}`, { body: { action } }), action === "leave" ? "You've left the queue" : action === "finish" ? "Thanks, the next person has been told" : undefined);

  if (items.length === 0) {
    return (
      <Card>
        <EmptyState icon={PackageOpen} title="Nothing listed yet" description="Ask your trainer what's on the floor." />
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {entry && (
        <Card className="border-lime/40">
          <CardBody className="flex flex-wrap items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-lime-soft text-lime">
              <Clock className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{entry.status === "using" ? `Using ${entry.equipmentName}` : entry.canStart ? `Your turn: ${entry.equipmentName}` : `Number ${entry.position} for ${entry.equipmentName}`}</div>
              <div className="text-[13px] text-ink-muted">
                {entry.status === "using" ? "Tap Done when you finish so the next person can start." : entry.canStart ? "It's free now." : `About ${entry.waitMinutes ?? "a few"} min. We'll notify you.`}
              </div>
            </div>
            <div className="flex gap-2">
              {entry.status === "using" ? (
                <Button loading={busy === "queue:finish"} onClick={() => void update("finish")}>
                  Done
                </Button>
              ) : entry.canStart ? (
                <Button loading={busy === "queue:start"} onClick={() => void update("start")}>
                  Start
                </Button>
              ) : null}
              <Button variant="ghost" loading={busy === "queue:leave"} onClick={() => void update("leave")}>
                Leave
              </Button>
            </div>
          </CardBody>
        </Card>
      )}

      {groups.map((g) => (
        <Card key={g.group}>
          <h2 className="px-5 pt-4 text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-subtle">{g.group}</h2>
          <ul className="divide-y divide-line px-5 pb-2">
            {g.items.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5 text-[14px]">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{i.name}</div>
                  {i.liveState === "out_of_service" && i.outOfServiceReason && <div className="truncate text-[12.5px] text-ink-muted">{i.outOfServiceReason}</div>}
                </div>
                <LiveChip i={i} />
                <div className="flex gap-1">
                  {!entry && i.liveState !== "out_of_service" && (
                    <Button size="sm" variant="secondary" loading={busy === `join:${i.id}`} onClick={() => void join(i)}>
                      {i.liveState === "available" ? "Use" : "Queue"}
                    </Button>
                  )}
                  <Button size="icon" variant="ghost" aria-label={`Report a problem with ${i.name}`} onClick={() => setReporting(i)}>
                    <AlertTriangle />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ))}

      {reports.length > 0 && (
        <Card>
          <CardHeader title="Your reports" />
          <ul className="divide-y divide-line border-t border-line">
            {reports.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{r.equipmentName}</span>
                  {r.resolution && <span className="block truncate text-[12.5px] text-ink-muted">{r.resolution}</span>}
                </span>
                <Badge tone={r.status === "resolved" ? "success" : r.status === "in_progress" ? "info" : "warning"}>{REPORT_LABELS[r.status]}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {reporting && <ReportDialog item={reporting} onClose={() => setReporting(null)} />}
    </div>
  );
}

function ReportDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const router = useRouter();
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setSaving(true);
    setError(null);
    try {
      await api("/equipment/reports", { body: { equipmentId: item.id, description } });
      toast.success("Thanks. The gym team has been told.");
      onClose();
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError && err.fieldErrors.description ? err.fieldErrors.description : errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Report a problem: ${item.name}`}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={saving} onClick={() => void send()}>
            Send report
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="What's wrong" htmlFor="fault-desc">
          <Textarea id="fault-desc" rows={3} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Seat won't lock in place" />
        </Field>
        <FormError message={error} />
      </div>
    </Dialog>
  );
}
