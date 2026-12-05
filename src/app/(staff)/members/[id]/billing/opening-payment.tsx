"use client";

import { CalendarCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form";
import { api, errorMessage } from "@/lib/api";
import { durationLabel } from "@/shared/membership";
import { formatINR } from "@/shared/money";
import { METHOD_LABELS, RECORDABLE_METHODS } from "@/shared/schemas/billing";

type Plan = { id: string; name: string; durationUnit: "days" | "months"; durationValue: number; pricePaise: number };

/**
 * First time only: the member already paid at the desk before the gym moved
 * to FITO. The owner sets the date they paid; the membership runs from it.
 */
export function OpeningPayment({ memberId, memberName, plans, today }: { memberId: string; memberName: string; plans: Plan[]; today: string }) {
  const router = useRouter();
  const [planId, setPlanId] = useState(plans[0]?.id ?? "");
  const plan = plans.find((p) => p.id === planId);
  const [paidOn, setPaidOn] = useState(today);
  const [amount, setAmount] = useState(plan ? String(plan.pricePaise / 100) : "");
  const [method, setMethod] = useState<(typeof RECORDABLE_METHODS)[number]>("cash");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (plans.length === 0) return null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/members/${memberId}/opening-payment`, { body: { planId, paidOn, amount, method } });
      toast.success(`${memberName}'s payment on record`);
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Already paid by hand?"
        description="If they paid at the desk before you moved to FITO, enter the date they paid. Their membership runs from that day, so they aren't asked to pay again. You can do this once, before anything else is recorded."
      />
      <CardBody>
        <form onSubmit={save} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Plan they paid for" htmlFor="o-plan">
            <Select
              id="o-plan"
              value={planId}
              onChange={(e) => {
                setPlanId(e.target.value);
                const p = plans.find((x) => x.id === e.target.value);
                if (p) setAmount(String(p.pricePaise / 100));
              }}
            >
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {durationLabel(p.durationUnit, p.durationValue)} · {formatINR(p.pricePaise)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Date they paid" htmlFor="o-date">
            <Input id="o-date" type="date" max={today} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} required />
          </Field>
          <Field label="Amount paid (₹)" htmlFor="o-amount">
            <Input id="o-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required />
          </Field>
          <Field label="Paid by" htmlFor="o-method">
            <Select id="o-method" value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
              {RECORDABLE_METHODS.map((m) => (
                <option key={m} value={m}>
                  {METHOD_LABELS[m]}
                </option>
              ))}
            </Select>
          </Field>
          {error && (
            <p role="alert" className="text-sm text-danger sm:col-span-2">
              {error}
            </p>
          )}
          <div className="sm:col-span-2">
            <Button type="submit" loading={busy}>
              <CalendarCheck /> Save paid date
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
