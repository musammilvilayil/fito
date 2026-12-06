import { Landmark } from "lucide-react";
import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page";
import { EmptyState } from "@/components/ui/states";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatDate, formatDateTime } from "@/shared/dates";
import { formatINR } from "@/shared/money";
import { requirePlatformSession } from "@/server/auth/page";
import { platformPayouts } from "@/server/modules/payments/online";
import { PayoutAccountForm } from "./payout-account-form";

export const metadata: Metadata = { title: "Gym payouts" };

export default async function PlatformPayoutsPage() {
  const session = await requirePlatformSession();
  const data = await platformPayouts(session);
  const fee = data.settlements.reduce((s, r) => s + r.feePaise, 0);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Gym payouts"
        description={`Razorpay Route: each gym is a linked account. FITO keeps ${data.terms.feePercent}% of every online payment (Razorpay's fee comes out of it); the rest is held and released to the gym ${data.terms.settlementSchedule === "daily" ? "the day after each payment" : `on day ${data.terms.settlementDay} of the next month`}.`}
      />
      {!data.gatewayReady && (
        <p className="rounded-[var(--radius-card)] border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">
          Razorpay keys aren&apos;t set on this server (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET), so no gym can take online payments yet.
        </p>
      )}

      <Card>
        <CardHeader
          title="Gyms"
          description="Create the linked account and finish KYC in the Razorpay dashboard (Route → Linked accounts), then paste its acc_ id here."
        />
        {data.gyms.length === 0 ? (
          <EmptyState icon={Landmark} title="No requests yet" description="Gyms ask for online payments from Payments → Online payments." />
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {data.gyms.map((g) => (
              <li key={g.id} className="grid gap-3 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:items-center">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-semibold">{g.name}</span>
                    <Badge tone={g.payouts.status === "active" ? "success" : g.payouts.status === "paused" ? "danger" : "warning"}>
                      {g.payouts.status === "active" ? "Active" : g.payouts.status === "paused" ? "Paused" : "Requested"}
                    </Badge>
                  </div>
                  <div className="text-[13px] text-ink-muted">
                    {[g.city, g.payouts.requestedAt ? `requested ${formatDateTime(g.payouts.requestedAt)}` : null].filter(Boolean).join(" · ")}
                  </div>
                  {g.payouts.contactNote && <p className="mt-1 text-[13px]">“{g.payouts.contactNote}”</p>}
                </div>
                <PayoutAccountForm gymId={g.id} gymName={g.name} accountId={g.payouts.razorpayAccountId} status={g.payouts.status} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="Settlements" description={`FITO fee across all settlements: ${formatINR(fee)}`} />
        {data.settlements.length === 0 ? (
          <EmptyState icon={Landmark} title="No online payments yet" />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Gym</TH>
                <TH>Settles</TH>
                <TH className="text-right">Payments</TH>
                <TH className="text-right">Collected</TH>
                <TH className="text-right">FITO fee</TH>
                <TH className="text-right">Razorpay fee</TH>
                <TH className="text-right">To gym</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {data.settlements.map((s) => (
                <TR key={`${s.gymId}-${s.settleOn}`}>
                  <TD className="font-medium">{s.gymName}</TD>
                  <TD>{formatDate(s.settleOn)}</TD>
                  <TD className="tabular text-right">{s.count}</TD>
                  <TD className="tabular text-right">{formatINR(s.grossPaise)}</TD>
                  <TD className="tabular text-right">{formatINR(s.feePaise)}</TD>
                  <TD className="tabular text-right text-ink-muted">{formatINR(s.gatewayFeePaise)}</TD>
                  <TD className="tabular text-right font-semibold">{formatINR(s.sharePaise)}</TD>
                  <TD>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge tone={s.status === "released" ? "success" : "info"}>{s.status === "released" ? "Released" : "Scheduled"}</Badge>
                      {s.transferErrors > 0 && <Badge tone="danger">{s.transferErrors} transfer failed</Badge>}
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
