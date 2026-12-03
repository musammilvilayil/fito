"use client";

import { Package, Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { SERVICE_MODE_LABELS, servicePrice } from "@/components/business/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/states";
import { api, errorMessage } from "@/lib/api";
import { fieldError, useApiForm } from "@/lib/use-api-form";
import { formatINR } from "@/shared/money";
import { businessServiceSchema } from "@/shared/schemas/business";

type Service = {
  id: string;
  title: string;
  description: string;
  priceType: "fixed" | "from" | "enquiry";
  pricePaise: number | null;
  durationMinutes: number | null;
  mode: keyof typeof SERVICE_MODE_LABELS;
  isActive: boolean;
};

export function ServiceList({ services }: { services: Service[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Service | "new" | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);

  async function toggle(s: Service) {
    setToggling(s.id);
    try {
      await api(`/business/services/${s.id}`, {
        body: { title: s.title, description: s.description, priceType: s.priceType, price: s.pricePaise === null ? null : s.pricePaise / 100, durationMinutes: s.durationMinutes, mode: s.mode, isActive: !s.isActive },
      });
      toast.success(s.isActive ? "Hidden from members" : "Shown to members");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setToggling(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => setEditing("new")}>
          <Plus /> Add service
        </Button>
      </div>
      {services.length === 0 ? (
        <Card>
          <EmptyState icon={Package} title="No services yet" description="Add at least one service before you send your profile for verification." action={<Button onClick={() => setEditing("new")}>Add your first service</Button>} />
        </Card>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel">
          {services.map((s) => (
            <li key={s.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{s.title}</span>
                  {!s.isActive && <Badge>Hidden</Badge>}
                </div>
                <p className="text-[13px] text-ink-muted">
                  {[servicePrice(s.priceType, s.pricePaise, (p) => formatINR(p)), s.durationMinutes ? `${s.durationMinutes} min` : null, SERVICE_MODE_LABELS[s.mode]].filter(Boolean).join(" · ")}
                </p>
                {s.description && <p className="mt-1 line-clamp-2 text-[13px] text-ink-subtle">{s.description}</p>}
              </div>
              <div className="flex shrink-0 gap-2">
                <Button size="sm" variant="ghost" loading={toggling === s.id} onClick={() => void toggle(s)}>
                  {s.isActive ? "Hide" : "Show"}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setEditing(s)}>
                  <Pencil /> Edit
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && <ServiceDialog key={editing === "new" ? "new" : editing.id} service={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ServiceDialog({ service, onClose }: { service: Service | null; onClose: () => void }) {
  const router = useRouter();
  const { form, formError, run, errors, submitting } = useApiForm(businessServiceSchema, {
    title: service?.title ?? "",
    description: service?.description ?? "",
    priceType: service?.priceType ?? "fixed",
    price: service?.pricePaise != null ? service.pricePaise / 100 : undefined,
    durationMinutes: service?.durationMinutes ?? undefined,
    mode: service?.mode ?? "in_person",
    isActive: service?.isActive ?? true,
  });
  const r = form.register;
  const priceType = form.watch("priceType");

  const save = () =>
    run(async (values) => {
      const body = {
        ...values,
        price: values.priceType === "enquiry" || values.price === "" || values.price === undefined ? null : values.price,
        durationMinutes: values.durationMinutes === "" || values.durationMinutes === undefined ? null : values.durationMinutes,
      };
      await api(service ? `/business/services/${service.id}` : "/business/services", { body });
      toast.success(service ? "Service updated" : "Service added");
      onClose();
      router.refresh();
    });

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={service ? "Edit service" : "Add a service"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={submitting} onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      <form
        noValidate
        className="grid grid-cols-2 gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Service name" htmlFor="svc-title" required className="col-span-2" error={fieldError(errors, "title")}>
          <Input id="svc-title" maxLength={100} {...r("title")} />
        </Field>
        <Field label="Description" htmlFor="svc-desc" className="col-span-2" error={fieldError(errors, "description")}>
          <Textarea id="svc-desc" rows={3} maxLength={800} {...r("description")} />
        </Field>
        <Field label="Pricing" htmlFor="svc-pricetype">
          <Select id="svc-pricetype" {...r("priceType")}>
            <option value="fixed">Fixed price</option>
            <option value="from">Starting from</option>
            <option value="enquiry">Price on enquiry</option>
          </Select>
        </Field>
        <Field label="Price (₹)" htmlFor="svc-price" error={fieldError(errors, "price")}>
          <Input id="svc-price" type="number" inputMode="decimal" min={0} step="1" disabled={priceType === "enquiry"} {...r("price")} />
        </Field>
        <Field label="Length (minutes)" htmlFor="svc-duration" hint="Optional" error={fieldError(errors, "durationMinutes")}>
          <Input id="svc-duration" type="number" inputMode="numeric" min={5} max={600} {...r("durationMinutes")} />
        </Field>
        <Field label="Where" htmlFor="svc-mode">
          <Select id="svc-mode" {...r("mode")}>
            {Object.entries(SERVICE_MODE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <div className="col-span-2">
          <Checkbox label="Show this service to members" {...r("isActive")} />
        </div>
        <div className="col-span-2">
          <FormError message={formError} />
        </div>
      </form>
    </Dialog>
  );
}
