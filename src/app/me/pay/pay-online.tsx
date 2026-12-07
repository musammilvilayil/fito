"use client";

import { CheckCircle2, CreditCard, RefreshCw, Repeat } from "lucide-react";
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
import { UpiClaimList, UpiPayDialog, type UpiClaim, type UpiItem } from "./upi-pay";

type Due = { membershipId: string; planName: string; startDate: string; endDate: string; duePaise: number; feePaise: number; chargePaise: number };
type Renewal = {
  planId: string;
  name: string;
  durationUnit: string;
  durationValue: number;
  totalPaise: number;
  admissionPaise: number;
  feePaise: number;
  chargePaise: number;
  autopayChargePaise: number | null;
};
type Autopay = { id: string; planName: string; chargePaise: number; basePaise: number; feePaise: number; status: string; startAt: string; chargeCount: number; lastChargedAt: string | null };
type AutopayStart = {
  autopayId: string;
  provider: "razorpay" | "fake";
  key: string;
  subscriptionId: string;
  chargePaise: number;
  startsNow: boolean;
  startAt: string;
  description: string;
  gymName: string;
  prefill: { name?: string; email?: string; contact?: string };
  notes: Record<string, string>;
};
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
type TestCheckout = { kind: "order"; order: Order } | { kind: "autopay"; start: AutopayStart };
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
export function PayOnline({
  mode,
  upiClaims,
  enabled,
  feePercent,
  standardFeePercent,
  inTrial,
  autopay,
  dues,
  renewals,
  recent,
}: {
  mode: "razorpay" | "upi" | "route" | "off";
  upiClaims: UpiClaim[];
  enabled: boolean;
  feePercent: number;
  standardFeePercent: number;
  inTrial: boolean;
  autopay: Autopay | null;
  dues: Due[];
  renewals: Renewal[];
  recent: Recent[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [test, setTest] = useState<TestCheckout | null>(null);
  const [paid, setPaid] = useState<number | null>(null);
  const [upiItem, setUpiItem] = useState<UpiItem | null>(null);
  const upi = mode === "upi";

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
        setTest({ kind: "order", order });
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

  async function confirmAutopay(start: AutopayStart, r: CheckoutResult) {
    try {
      const res = await api<{ autopay: Autopay | null }>("/me/autopay/confirm", {
        body: { autopayId: start.autopayId, gatewayPaymentId: r.razorpay_payment_id, signature: r.razorpay_signature },
      });
      toast.success(res.autopay && res.autopay.chargeCount > 0 ? `Autopay on. ${formatINR(start.chargePaise)} paid.` : "Autopay on");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function startAutopay(planId: string) {
    const key = `autopay:${planId}`;
    setBusy(key);
    setPaid(null);
    try {
      const start = await api<AutopayStart>("/me/autopay", { body: { planId } });
      if (start.provider === "fake") {
        setTest({ kind: "autopay", start });
        return;
      }
      await loadCheckout();
      const Razorpay = (window as unknown as { Razorpay: RazorpayCtor }).Razorpay;
      const rzp = new Razorpay({
        key: start.key,
        subscription_id: start.subscriptionId,
        name: start.gymName,
        description: start.description,
        prefill: start.prefill,
        notes: start.notes,
        theme: { color: "#b8f34a" },
        handler: (r: CheckoutResult) => void confirmAutopay(start, r),
        modal: { ondismiss: () => setBusy(null), confirm_close: true },
      });
      rzp.on("payment.failed", (r) => toast.error(r.error?.description ?? "Autopay couldn't be set up. You can try again."));
      rzp.open();
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(null);
    }
  }

  async function stopAutopay() {
    setBusy("autopay:stop");
    try {
      await api("/me/autopay", { method: "DELETE" });
      toast.success("Autopay turned off");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function testPay(outcome: "captured" | "failed") {
    const t = test!;
    setTest(null);
    try {
      if (t.kind === "order") {
        const r = await api<{ paymentId: string; signature: string }>("/me/payments/fake-checkout", { body: { orderId: t.order.orderId, outcome } });
        await confirm(t.order, { razorpay_payment_id: r.paymentId, razorpay_signature: r.signature });
      } else if (outcome === "failed") {
        toast.error("Autopay wasn't set up. You can try again.");
        setBusy(null);
      } else {
        const r = await api<{ paymentId: string; signature: string }>("/me/autopay/fake-checkout", { body: { autopayId: t.start.autopayId } });
        await confirmAutopay(t.start, { razorpay_payment_id: r.paymentId, razorpay_signature: r.signature });
      }
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(null);
    }
  }

  const feeNote = (base: number, fee: number) => (fee > 0 ? `${formatINR(base)} + ${formatINR(fee)} FITO fee` : null);

  if (!enabled) {
    return upiClaims.length > 0 ? (
      <UpiClaimList claims={upiClaims} />
    ) : (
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

      {inTrial && (
        <p className="rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3 text-[13px] text-ink-muted">
          No FITO fee right now: your gym is in its first month on FITO. After that, online payments carry a {standardFeePercent}% fee.
        </p>
      )}

      {autopay && (
        <Card>
          <CardHeader
            title="Autopay on"
            description={`${autopay.planName} · ${formatINR(autopay.chargePaise)} each time (${formatINR(autopay.basePaise)} + ${formatINR(autopay.feePaise)} FITO fee)`}
          />
          <CardBody className="flex flex-wrap items-center gap-3 border-t border-line text-sm">
            <span className="min-w-0 flex-1 text-ink-muted">
              {autopay.status === "pending" || autopay.status === "halted"
                ? "The last charge didn't go through. Check your bank or UPI app, or pay below."
                : autopay.lastChargedAt
                  ? `Last charged ${formatDateTime(autopay.lastChargedAt)}. Renews by itself.`
                  : autopay.status === "created"
                    ? "Waiting for your approval in the payment window."
                    : `First charge ${formatDateTime(autopay.startAt)}.`}
            </span>
            <Button variant="ghost" onClick={() => void stopAutopay()} loading={busy === "autopay:stop"} disabled={busy !== null}>
              Turn off autopay
            </Button>
          </CardBody>
        </Card>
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
                    {feeNote(d.duePaise, d.feePaise) ? ` · ${feeNote(d.duePaise, d.feePaise)}` : ""}
                  </div>
                </div>
                <Button
                  onClick={() =>
                    upi
                      ? setUpiItem({ purpose: "dues", membershipId: d.membershipId, label: `${d.planName} dues` })
                      : void start(d.membershipId, { purpose: "dues", membershipId: d.membershipId })
                  } loading={busy === d.membershipId} disabled={busy !== null}>
                  Pay {formatINR(d.chargePaise)}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Renew"
          description={
            mode === "route"
              ? `Starts the day after your current membership ends. Pay once, or turn on autopay (UPI Autopay or card) and it renews by itself${feePercent === standardFeePercent ? "" : `; autopay includes the ${standardFeePercent}% FITO fee`}.`
              : "Starts the day after your current membership ends."
          }
        />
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
                    {feeNote(r.totalPaise, r.feePaise) ? ` · ${feeNote(r.totalPaise, r.feePaise)}` : ""}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => (upi ? setUpiItem({ purpose: "renewal", planId: r.planId, label: `Renew: ${r.name}` }) : void start(r.planId, { purpose: "renewal", planId: r.planId }))} loading={busy === r.planId} disabled={busy !== null}>
                    <RefreshCw /> Renew {formatINR(r.chargePaise)}
                  </Button>
                  {r.autopayChargePaise !== null && !autopay && (
                    <Button variant="ghost" onClick={() => void startAutopay(r.planId)} loading={busy === `autopay:${r.planId}`} disabled={busy !== null}>
                      <Repeat /> Autopay {formatINR(r.autopayChargePaise)}
                    </Button>
                  )}
                </div>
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
                <span>{r.purpose === "renewal" ? "Renewal" : r.purpose === "autopay" ? "Autopay" : "Dues"} · {formatDateTime(r.paidAt)}</span>
                <span className="tabular font-medium">{formatINR(r.amountPaise)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <UpiClaimList claims={upiClaims} />

      <p className="text-[12.5px] leading-relaxed text-ink-subtle">
        {upi ? "You pay the gym's UPI ID directly from your own UPI app. FITO never sees your UPI PIN." : "Payments are processed by Razorpay. FITO never sees your card or UPI PIN."}
      </p>
      {upiItem && <UpiPayDialog item={upiItem} onClose={() => setUpiItem(null)} />}

      <Dialog
        open={test !== null}
        onOpenChange={(o) => {
          if (!o) {
            setTest(null);
            setBusy(null);
          }
        }}
        title={test?.kind === "autopay" ? "Test autopay" : "Test payment"}
        description={
          test?.kind === "order"
            ? `${test.order.description} · ${formatINR(test.order.amountPaise)}`
            : test?.kind === "autopay"
              ? `${test.start.description} · ${formatINR(test.start.chargePaise)} ${test.start.startsNow ? "now and each renewal" : "each renewal"}`
              : undefined
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => void testPay("failed")}>
              Fail payment
            </Button>
            <Button onClick={() => void testPay("captured")}>{test?.kind === "autopay" ? "Approve autopay" : "Pay now"}</Button>
          </>
        }
      >
        <p className="text-sm text-ink-muted">This server uses the test payment service, so no money moves.</p>
      </Dialog>
    </div>
  );
}
