import type { Metadata } from "next";
import { inGym } from "@/server/auth/context";
import { requireMemberContext } from "@/server/auth/page";
import { myAutopay } from "@/server/modules/payments/autopay";
import { memberPayOptions } from "@/server/modules/payments/online";
import { PayOnline } from "./pay-online";

export const metadata: Metadata = { title: "Pay online" };

export default async function PayPage() {
  const ctx = await requireMemberContext();
  const [options, autopay] = await inGym(ctx, async (tx) => [await memberPayOptions(tx, ctx), await myAutopay(tx, ctx)] as const);
  return (
    <div className="space-y-5">
      <div>
        <div className="eyebrow mb-3">Payments</div>
        <h1 className="font-display text-[32px] font-bold leading-[1.02] tracking-[-0.04em] sm:text-[38px]">Pay online</h1>
        <p className="mt-1 text-sm text-ink-muted">
          {options.enabled
            ? options.mode === "upi"
              ? `Pay ${options.gymName}'s UPI ID from any UPI app. Your receipt appears once the gym confirms it.`
              : `Pay ${options.gymName} by UPI, card or net banking. Your receipt appears straight away.`
            : `${options.gymName} doesn't take online payments yet. Please pay at the front desk.`}
        </p>
      </div>
      <PayOnline
        mode={options.mode}
        upiClaims={options.upiClaims.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() }))}
        enabled={options.enabled}
        feePercent={options.feePercent}
        standardFeePercent={options.standardFeePercent}
        inTrial={options.inTrial}
        autopay={autopay ? { ...autopay, startAt: autopay.startAt.toISOString(), lastChargedAt: autopay.lastChargedAt ? autopay.lastChargedAt.toISOString() : null } : null}
        dues={options.dues}
        renewals={options.renewals.map((r) => ({ ...r }))}
        recent={options.recent.map((r) => ({ ...r, paidAt: r.paidAt ? r.paidAt.toISOString() : null }))}
      />
    </div>
  );
}
