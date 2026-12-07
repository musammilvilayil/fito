import { CalendarClock, Landmark, Percent, Repeat } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader, StatCard } from "@/components/ui/page";
import { AccessDenied, EmptyState } from "@/components/ui/states";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatDate, formatDateTime } from "@/shared/dates";
import { formatINR } from "@/shared/money";
import { hasPermission, inGym } from "@/server/auth/context";
import { requireStaffContext } from "@/server/auth/page";
import { listUpiClaims } from "@/server/modules/payments/direct";
import { gymPayouts } from "@/server/modules/payments/online";
import { Suspense } from "react";
import { DirectPaySettings, UpiClaims } from "./direct-pay";
import { RequestOnline } from "./request-online";

export const metadata: Metadata = { title: "Online payments" };

export default async function OnlinePaymentsPage() {
  const ctx = await requireStaffContext();
  if (!hasPermission(ctx, "payments.view")) return <AccessDenied />;
  const [data, claims] = await inGym(ctx, async (tx) => [await gymPayouts(tx, ctx), await listUpiClaims(tx, ctx)] as const);
  const { payouts, terms, direct } = data;
  const viaFito = direct.mode === "route" || (direct.mode === "off" && !direct.razorpay && !direct.upi) || data.settlements.length > 0;
  const scheduled = data.settlements.find((s) => s.status === "scheduled");
  const active = payouts?.status === "active";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Payments"
        title="Online payments"
        description="Members pay dues and renew from the FITO app, and the money goes to your account."
      />

      <Suspense>
        <DirectPaySettings
          canManage={hasPermission(ctx, "gym.manage")}
          direct={{ ...direct, razorpay: direct.razorpay ? { ...direct.razorpay, connectedAt: direct.razorpay.connectedAt.toISOString() } : null }}
        />
      </Suspense>

      {(direct.mode === "upi" || claims.length > 0) && (
        <UpiClaims
          canRecord={hasPermission(ctx, "payments.record")}
          timezone={ctx.gym.timezone}
          claims={claims.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() }))}
        />
      )}

      {viaFito && (
        <>
      <h2 className="pt-2 text-[17px] font-bold tracking-[-0.02em]">Payments through FITO</h2>
      <p className="-mt-4 text-[13px] text-ink-muted">
        {`The other option: FITO's Razorpay collects with autopay included. Members pay your price plus a ${terms.standardFeePercent}% FITO fee, and Razorpay pays your full price into your bank on the ${ordinal(terms.settlementDay)} of every month. Needs a call with the FITO team for KYC.`}
      </p>

      {data.inTrial && (
        <Card>
          <CardBody className="text-sm">
            <span className="font-medium">Free first month.</span>{" "}
            <span className="text-ink-muted">
              Until {formatDate(data.trialEndsOn)} members pay only your price, with no FITO fee; FITO covers Razorpay&apos;s charges. Autopay renewals always carry the {terms.standardFeePercent}% fee.
            </span>
          </CardBody>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 sm:gap-4">
        <StatCard label="Status" value={active ? "On" : payouts?.status === "requested" ? "Requested" : payouts?.status === "paused" ? "Paused" : "Off"} icon={Landmark} tone={active ? "lime" : "default"} />
        <StatCard
          label="Next settlement"
          value={scheduled ? formatINR(scheduled.sharePaise) : formatINR(0)}
          icon={CalendarClock}
          hint={`On ${formatDate(scheduled?.settleOn ?? data.nextSettlement)}`}
        />
        <StatCard
          label="FITO fee"
          value={data.inTrial ? "0%" : `${terms.standardFeePercent}%`}
          icon={Percent}
          hint={data.inTrial ? `Free until ${formatDate(data.trialEndsOn)}` : "Paid by the member, on top of your price"}
        />
        <StatCard label="On autopay" value={String(data.autopayCount)} icon={Repeat} hint="Members who renew by themselves" />
      </div>

      {!active && (
        <Card>
          <CardHeader
            title={payouts?.status === "requested" ? "We're setting it up" : payouts?.status === "paused" ? "Online payments are paused" : "Switch on online payments"}
            description={
              payouts?.status === "requested"
                ? `Requested on ${formatDateTime(payouts.requestedAt)}. The FITO team will call you to finish Razorpay's KYC (PAN, bank account and business proof). Members can pay online as soon as it's done.`
                : payouts?.status === "paused"
                  ? "The FITO team paused online payments for this gym. Members pay at the front desk until it's back. Contact FITO support."
                  : "Members pay dues and renew from their phone. Money is collected by Razorpay and paid into your bank account once a month. FITO never stores your bank details: Razorpay verifies them."
            }
          />
          {payouts?.status !== "paused" && hasPermission(ctx, "gym.manage") && (
            <CardBody>
              <RequestOnline requested={payouts?.status === "requested"} />
            </CardBody>
          )}
          {!data.gatewayReady && (
            <CardBody className="pt-0 text-[13px] text-warning">This server has no payment gateway keys yet, so online payments can&apos;t start even once approved.</CardBody>
          )}
        </Card>
      )}

      <Card>
        <CardHeader title="Monthly settlements" description="What Razorpay pays into your bank, by settlement date." />
        {data.settlements.length === 0 ? (
          <EmptyState icon={CalendarClock} title="No online payments yet" description="Once members pay online, each month's total shows here." />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Settlement date</TH>
                <TH className="text-right">Payments</TH>
                <TH className="text-right">Members paid</TH>
                <TH className="text-right">FITO fee</TH>
                <TH className="text-right">To your bank</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {data.settlements.map((s) => (
                <TR key={s.settleOn}>
                  <TD className="font-medium">{formatDate(s.settleOn)}</TD>
                  <TD className="tabular text-right">{s.count}</TD>
                  <TD className="tabular text-right">{formatINR(s.grossPaise)}</TD>
                  <TD className="tabular text-right text-ink-muted">{formatINR(s.feePaise)}</TD>
                  <TD className="tabular text-right font-semibold">{formatINR(s.sharePaise)}</TD>
                  <TD>
                    <Badge tone={s.status === "released" ? "success" : "info"}>{s.status === "released" ? "Released" : "Scheduled"}</Badge>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
        </>
      )}

      {data.recent.length > 0 && (
        <Card>
          <CardHeader title="Recent online payments" />
          <Table>
            <THead>
              <TR>
                <TH>Member</TH>
                <TH>Paid</TH>
                <TH className="text-right">Amount</TH>
                <TH className="text-right">Your share</TH>
                <TH>Settles</TH>
              </TR>
            </THead>
            <TBody>
              {data.recent.map((r) => (
                <TR key={r.id}>
                  <TD>
                    <Link href={`/members/${r.memberId}`} className="font-medium hover:underline">
                      {r.memberName}
                    </Link>
                    <div className="text-[12.5px] text-ink-subtle">{r.purpose === "renewal" ? "Renewal" : r.purpose === "autopay" ? "Autopay" : "Dues"}</div>
                  </TD>
                  <TD className="text-ink-muted">{formatDateTime(r.paidAt, ctx.gym.timezone)}</TD>
                  <TD className="tabular text-right">{formatINR(r.amountPaise)}</TD>
                  <TD className="tabular text-right font-medium">{formatINR(r.sharePaise)}</TD>
                  <TD className="text-ink-muted">{r.direct ? "Your Razorpay" : formatDate(r.settleOn)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}

      <p className="text-[12.5px] leading-relaxed text-ink-subtle">
        Refunds of payments through FITO go through FITO support, so the amount is also taken back from your settlement. Cash, UPI-to-your-account and card payments at the desk are
        unchanged and never pass through FITO.
      </p>
    </div>
  );
}

function ordinal(n: number) {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
}
