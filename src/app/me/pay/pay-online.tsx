"use client";

import { CheckCircle2, CreditCard, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/states";
import { api, errorMessage } from "@/lib/api";
import { formatDate, formatDateTime } from "@/shared/dates";
import { durationLabel, type DurationUnit } from "@/shared/membership";
import { formatINR } from "@/shared/money";

type Due = { membershipId: string; planName: string; startDate: string; endDate: string; duePaise: number };
type Renewal = { planId: string; name: string; durationUnit: string; durationValue: number; totalPaise: number; admissionPaise: number };
type Recent = { id: string; amountPaise: number; purpose: string; paidAt: string | null };
type Order = {
  orderId: string;
  provider: "razorpay" | "fake";
  key: string;
  gatewayOrderId: string;
  amountPaise: number;
  description: string;
  gymName: string;
  prefill: { name?: string; email?: string; contact?: string };
  notes: Record<string, string>;
};
type CheckoutResult = { razorpay_payment_id: string; razorpay_signature: string };
type RazorpayCtor = new (options: Record<string, unknown>) => { open: () => void; on: (event: string, cb: (r: { error?: { description?: string } }) => void) => void };

let scriptPromise: Promise<void> | null = null;
function loadCheckout() {
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error("Couldn't load the payment window. Check your connection and try again."));
    };
    document.body.appendChild(s);
  });
  return scriptPromise;
}

/**
 * Member pays dues or renews online. Razorpay Checkout collects the money;
 * FITO verifies the payment with Razorpay before recording it.
 */
export function PayOnline({ enabled, dues, renewals, recent }: { enabled: boolean; dues: Due[]; renewals: Renewal[]; recent: Recent[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [testOrder, setTestOrder] = useState<Order | null>(null);
  const [paid, setPaid] = useState<number | null>(null);

  async function confirm(order: Order, r: CheckoutResult) {
    try {
      const res = await api<{ status: string }>("/me/payments/confirm", {
        body: { orderId: order.orderId, gatewayPaymentId: r.razorpay_payment_id, signature: r.razorpay_signature },
      });
      if (res.status === "paid") {
        setPaid(order.amountPaise);
        toast.success(`Paid ${formatINR(order.amountPaise)}`);
        router.refresh();
      } else if (res.status === "failed") {
        toast.error("The payment didn't go through. No money was taken, or it will be returned by your bank.");
      } else {
        toast.message("Payment received. It will show here in a few minutes, once your bank confirms it.");
      }
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function start(key: string, body: { purpose: "dues"; membershipId: string } | { purpose: "renewal"; planId: string }) {
    setBusy(key);
    setPaid(null);
    try {
      const order = await api<Order>("/me/payments", { body });
      if (order.provider === "fake") {
        setTestOrder(order);
        return;
      }
      await loadCheckout();
      const Razorpay = (window as unknown as { Razorpay: RazorpayCtor }).Razorpay;
      const rzp = new Razorpay({
        key: order.key,
        order_id: order.gatewayOrderId,
        amount: order.amountPaise,
        currency: "INR",
        name: order.gymName,
        description: order.description,
        prefill: order.prefill,
        notes: order.notes,
        theme: { color: "#b8f34a" },
        handler: (r: CheckoutResult) => void confirm(order, r),
        modal: { ondismiss: () => setBusy(null), confirm_close: true },
      });
      rzp.on("payment.failed", (r) => toast.error(r.error?.description ?? "The payment failed. You can try again."));
      rzp.open();
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(null);
    }
  }

  async function testPay(outcome: "captured" | "failed") {
    const order = testOrder!;
    setTestOrder(null);
    try {
      const r = await api<{ paymentId: string; signature: string }>("/me/payments/fake-checkout", { body: { orderId: order.orderId, outcome } });
      await confirm(order, { razorpay_payment_id: r.paymentId, razorpay_signature: r.signature });
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(null);
    }
  }

  if (!enabled) {
    return (
      <Card>
        <EmptyState icon={CreditCard} title="Online payments aren't on" description="Your gym hasn't switched on online payments yet. Pay at the front desk; your receipt still shows in the app." />
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      {paid !== null && (
        <div role="status" className="flex items-center gap-3 rounded-[var(--radius-card)] border border-success/30 bg-success/10 px-4 py-3 text-sm">
          <CheckCircle2 className="size-5 shrink-0 text-success" />
          <span>
            <span className="tabular font-semibold">{formatINR(paid)}</span> paid. Your receipt is in your profile.
          </span>
        </div>
      )}

      <Card>
        <CardHeader title="Amount due" description={dues.length ? "Pay what's left on a membership." : undefined} />
        {dues.length === 0 ? (
          <CardBody className="text-sm text-ink-muted">Nothing due. You&apos;re all paid up.</CardBody>
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {dues.map((d) => (
              <li key={d.membershipId} className="flex flex-wrap items-center gap-3 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{d.planName}</div>
                  <div className="text-[13px] text-ink-muted">
                    {formatDate(d.startDate)} – {formatDate(d.endDate)}
                  </div>
                </div>
                <Button onClick={() => void start(d.membershipId, { purpose: "dues", membershipId: d.membershipId })} loading={busy === d.membershipId} disabled={busy !== null}>
                  Pay {formatINR(d.duePaise)}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="Renew" description="Starts the day after your current membership ends." />
        {renewals.length === 0 ? (
          <CardBody className="text-sm text-ink-muted">No plans are open for online renewal. Ask the front desk.</CardBody>
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {renewals.map((r) => (
              <li key={r.planId} className="flex flex-wrap items-center gap-3 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{r.name}</div>
                  <div className="text-[13px] text-ink-muted">
                    {durationLabel(r.durationUnit as DurationUnit, r.durationValue)}
                    {r.admissionPaise > 0 ? ` · includes ${formatINR(r.admissionPaise)} admission` : ""}
                  </div>
                </div>
                <Button variant="secondary" onClick={() => void start(r.planId, { purpose: "renewal", planId: r.planId })} loading={busy === r.planId} disabled={busy !== null}>
                  <RefreshCw /> {formatINR(r.totalPaise)}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {recent.length > 0 && (
        <Card>
          <CardHeader title="Paid online" />
          <ul className="divide-y divide-line border-t border-line">
            {recent.map((r) => (
              <li key={r.id} className="flex justify-between gap-3 px-5 py-3 text-sm">
                <span>{r.purpose === "renewal" ? "Renewal" : "Dues"} · {formatDateTime(r.paidAt)}</span>
                <span className="tabular font-medium">{formatINR(r.amountPaise)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <p className="text-[12.5px] leading-relaxed text-ink-subtle">Payments are processed by Razorpay. FITO never sees your card or UPI PIN.</p>

      <Dialog
        open={testOrder !== null}
        onOpenChange={(o) => {
          if (!o) {
            setTestOrder(null);
            setBusy(null);
          }
        }}
        title="Test payment"
        description={testOrder ? `${testOrder.description} · ${formatINR(testOrder.amountPaise)}` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => void testPay("failed")}>
              Fail payment
            </Button>
            <Button onClick={() => void testPay("captured")}>Pay now</Button>
          </>
        }
      >
        <p className="text-sm text-ink-muted">This server uses the test payment service, so no money moves.</p>
      </Dialog>
    </div>
  );
}
