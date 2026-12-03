"use client";

import { Wrench } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError, Input, Textarea } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/states";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatDate } from "@/shared/dates";

export type CareInfo = {
  id: string;
  name: string;
  status: "available" | "out_of_service";
  outOfServiceReason: string | null;
  typicalUseMinutes: number;
  lastServicedOn: string | null;
  nextServiceDue: string | null;
  liveState: "available" | "in_use" | "queued" | "out_of_service";
  using: number;
  waiting: number;
};

/** Status chip for a row: out of service, service due, or live use. */
export function CareBadge({ item, today }: { item: CareInfo; today: string }) {
  if (item.status === "out_of_service") return <Badge tone="danger">Out of service</Badge>;
  if (item.nextServiceDue && item.nextServiceDue <= today) return <Badge tone="warning">Service due</Badge>;
  if (item.waiting > 0) return <Badge tone="info">{item.waiting} waiting</Badge>;
  if (item.liveState === "in_use") return <Badge tone="lime">In use</Badge>;
  return null;
}

/** Out of service / back in use, and the service schedule. */
export function CareDialog({ item, onClose }: { item: CareInfo; onClose: () => void }) {
  const router = useRouter();
  const [reason, setReason] = useState(item.outOfServiceReason ?? "");
  const [typical, setTypical] = useState(String(item.typicalUseMinutes));
  const [last, setLast] = useState(item.lastServicedOn ?? "");
  const [next, setNext] = useState(item.nextServiceDue ?? "");
  const [busy, setBusy] = useState<"status" | "schedule" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const out = item.status === "out_of_service";

  async function run(kind: "status" | "schedule", fn: () => Promise<unknown>, done: string) {
    setBusy(kind);
    setError(null);
    setFieldErrors({});
    try {
      await fn();
      toast.success(done);
      onClose();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) setFieldErrors(err.fieldErrors);
      setError(errorMessage(err));
      setBusy(null);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={item.name} description={out ? `Out of service: ${item.outOfServiceReason ?? ""}` : "In use on the floor"}>
      <div className="space-y-6">
        <section className="space-y-3">
          <h3 className="text-[13px] font-semibold text-ink">{out ? "Bring it back" : "Take it out of service"}</h3>
          {out ? (
            <Button
              loading={busy === "status"}
              onClick={() => void run("status", () => api(`/equipment/${item.id}/status`, { body: { status: "available" } }), `${item.name} is back in use`)}
            >
              Mark as working
            </Button>
          ) : (
            <>
              <Field label="What's wrong" htmlFor="oos-reason" error={fieldErrors.reason} hint="Members see this. Anyone queuing is taken off the queue and told.">
                <Textarea id="oos-reason" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Cable frayed, waiting for the technician" />
              </Field>
              <Button
                variant="danger"
                loading={busy === "status"}
                onClick={() => void run("status", () => api(`/equipment/${item.id}/status`, { body: { status: "out_of_service", reason } }), `${item.name} marked out of service`)}
              >
                Mark out of service
              </Button>
            </>
          )}
        </section>
        <section className="space-y-3 border-t border-line pt-5">
          <h3 className="text-[13px] font-semibold text-ink">Use and servicing</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Typical use (min)" htmlFor="care-typical" hint="Used for queue wait times" error={fieldErrors.typicalUseMinutes}>
              <Input id="care-typical" type="number" inputMode="numeric" min={1} max={120} value={typical} onChange={(e) => setTypical(e.target.value)} />
            </Field>
            <Field label="Last serviced" htmlFor="care-last" error={fieldErrors.lastServicedOn}>
              <Input id="care-last" type="date" value={last} onChange={(e) => setLast(e.target.value)} />
            </Field>
            <Field label="Next service due" htmlFor="care-next" error={fieldErrors.nextServiceDue}>
              <Input id="care-next" type="date" value={next} onChange={(e) => setNext(e.target.value)} />
            </Field>
          </div>
          <Button
            variant="secondary"
            loading={busy === "schedule"}
            onClick={() =>
              void run(
                "schedule",
                () => api(`/equipment/${item.id}/maintenance`, { body: { typicalUseMinutes: typical, lastServicedOn: last || null, nextServiceDue: next || null } }),
                "Saved",
              )
            }
          >
            Save
          </Button>
        </section>
        <FormError message={error && Object.keys(fieldErrors).length === 0 ? error : null} />
      </div>
    </Dialog>
  );
}

export type FaultReport = {
  id: string;
  equipmentName: string;
  reportedByName: string;
  description: string;
  status: "open" | "in_progress" | "resolved";
  resolution: string | null;
  createdAt: string;
};

/** Open fault reports from members and staff. */
export function FaultReports({ reports, canManage }: { reports: FaultReport[]; canManage: boolean }) {
  const router = useRouter();
  const [resolving, setResolving] = useState<FaultReport | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function start(r: FaultReport) {
    setBusy(r.id);
    try {
      await api(`/equipment/reports/${r.id}`, { method: "PATCH", body: { status: "in_progress" } });
      toast.success("Marked as being fixed");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader title="Fault reports" description={reports.length ? `${reports.length} open` : "Reported by members and staff"} />
      {reports.length === 0 ? (
        <EmptyState icon={Wrench} title="No open reports" description="When someone reports a broken machine, it shows up here." className="py-8" />
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {reports.map((r) => (
            <li key={r.id} className="space-y-2 px-5 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{r.equipmentName}</span>
                <Badge tone={r.status === "in_progress" ? "info" : "warning"}>{r.status === "in_progress" ? "Being fixed" : "Open"}</Badge>
              </div>
              <p className="text-ink-muted">{r.description}</p>
              <p className="text-[12px] text-ink-subtle">
                {r.reportedByName} · {formatDate(r.createdAt.slice(0, 10))}
              </p>
              {canManage && (
                <div className="flex gap-2">
                  {r.status === "open" && (
                    <Button size="sm" variant="ghost" loading={busy === r.id} onClick={() => void start(r)}>
                      Working on it
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" onClick={() => setResolving(r)}>
                    Resolve
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {resolving && <ResolveDialog report={resolving} onClose={() => setResolving(null)} />}
    </Card>
  );
}

function ResolveDialog({ report, onClose }: { report: FaultReport; onClose: () => void }) {
  const router = useRouter();
  const [resolution, setResolution] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await api(`/equipment/reports/${report.id}`, { method: "PATCH", body: { status: "resolved", resolution } });
      toast.success("Resolved. The person who reported it has been told.");
      onClose();
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError && err.fieldErrors.resolution ? err.fieldErrors.resolution : errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Resolve: ${report.equipmentName}`}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={saving} onClick={() => void save()}>
            Resolve
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="What was done" htmlFor="resolution">
          <Textarea id="resolution" rows={3} maxLength={500} value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="e.g. Replaced the cable" />
        </Field>
        <FormError message={error} />
      </div>
    </Dialog>
  );
}
