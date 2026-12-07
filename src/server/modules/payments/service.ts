import "server-only";
import type { z } from "zod";
import { addDays, financialYear, type ISODate } from "@/shared/dates";
import type { PaymentListQuery, PaymentMethod, recordPaymentSchema, refundSchema } from "@/shared/schemas/billing";
import { requirePermission, type GymContext } from "../../auth/context";
import { withId, type Tx } from "../../db/scope";
import type { PaymentDoc } from "../../db/types";
import { badRequest, conflict, forbidden, notFound } from "../../errors";
import { audit } from "../audit";
import { nextCounter } from "../counters";
import { getMember, gymToday } from "../members/service";

export { localDateOf, localHourOf, zonedTime } from "../gym-time";
import { localDateOf, zonedTime } from "../gym-time";

async function nextReceiptNumber(tx: Tx, ctx: GymContext, date: ISODate) {
  const fy = financialYear(date);
  const n = await nextCounter(tx, ctx.gym.id, `receipt:${fy}`);
  return `${ctx.gym.receiptPrefix}/${fy}/${String(n).padStart(4, "0")}`;
}

/** Net amount paid towards memberships (payments minus refunds, completed only). */
export async function paidByMembership(tx: Tx, membershipIds: string[]): Promise<Map<string, number>> {
  if (membershipIds.length === 0) return new Map();
  const rows = await tx.payments
    .aggregate<{ _id: string; paid: number }>([
      { $match: { membershipId: { $in: membershipIds }, status: "completed" } },
      { $group: { _id: "$membershipId", paid: { $sum: { $cond: [{ $eq: ["$kind", "payment"] }, "$amountPaise", { $multiply: ["$amountPaise", -1] }] } } } },
    ])
    .toArray();
  return new Map(rows.map((r) => [r._id, r.paid]));
}

async function membershipBalance(tx: Tx, ctx: GymContext, membershipId: string) {
  const m = await tx.memberships.findOne({ _id: membershipId }, { projection: { memberId: 1, totalPaise: 1, state: 1 } });
  if (!m) throw notFound("Membership not found.");
  const paid = (await paidByMembership(tx, [membershipId])).get(membershipId) ?? 0;
  return { memberId: m.memberId, total: m.totalPaise, paid, state: m.state };
}

function paymentDefaults(): Pick<PaymentDoc, "refundOfId" | "status" | "gateway" | "gatewayPaymentId" | "voidReason" | "voidedAt" | "voidedByUserId" | "createdAt"> {
  return { refundOfId: null, status: "completed", gateway: null, gatewayPaymentId: null, voidReason: null, voidedAt: null, voidedByUserId: null, createdAt: new Date() };
}

/** GST % in the gym's prices right now (0 without a GSTIN). */
export async function gymGstRate(tx: Tx, ctx: GymContext) {
  const g = await tx.gyms.findOne({ _id: ctx.gym.id }, { projection: { gstin: 1, gstRatePercent: 1 } });
  return g?.gstin && g.gstRatePercent ? g.gstRatePercent : null;
}

/** Inserts a completed payment with the next receipt number. Callers check permissions. */
export async function insertPayment(
  tx: Tx,
  ctx: GymContext,
  p: {
    memberId: string;
    membershipId: string;
    amountPaise: number;
    method: PaymentMethod;
    reference: string | null;
    notes: string | null;
    paidOn: ISODate | null;
  },
) {
  const today = gymToday(ctx);
  const paidOn = p.paidOn ?? today;
  if (paidOn > today) throw badRequest("Payment date can't be in the future.", { fieldErrors: { paidOn: "Future date" } });
  const paidAt = paidOn === today ? new Date() : zonedTime(paidOn, "12:00", ctx.gym.timezone);
  const gstRatePercent = await gymGstRate(tx, ctx);
  const row = await tx.payments.insertOne({
    ...paymentDefaults(),
    gstRatePercent,
    memberId: p.memberId,
    membershipId: p.membershipId,
    kind: "payment",
    amountPaise: p.amountPaise,
    method: p.method,
    paidAt,
    paidOn,
    reference: p.reference,
    notes: p.notes,
    receiptNumber: await nextReceiptNumber(tx, ctx, paidOn),
    recordedByUserId: ctx.user.id,
  });
  await audit(tx, ctx, "payment.record", "payment", row._id, { amount: p.amountPaise, method: p.method });
  return withId(row);
}

export async function recordPayment(tx: Tx, ctx: GymContext, input: z.output<typeof recordPaymentSchema>) {
  requirePermission(ctx, "payments.record");
  await getMember(tx, ctx, input.memberId);
  const bal = await membershipBalance(tx, ctx, input.membershipId);
  if (bal.memberId !== input.memberId) throw badRequest("That membership belongs to another member.");
  if (bal.state === "cancelled") throw badRequest("This membership is cancelled.");
  const due = bal.total - bal.paid;
  if (due <= 0) throw conflict("This membership is already fully paid.");
  if (input.amount <= 0) throw badRequest("Enter an amount.", { fieldErrors: { amount: "Enter an amount" } });
  if (input.amount > due) {
    throw badRequest(`Only ₹${(due / 100).toLocaleString("en-IN")} is due on this membership.`, {
      fieldErrors: { amount: "More than the amount due" },
    });
  }
  return insertPayment(tx, ctx, {
    memberId: input.memberId,
    membershipId: input.membershipId,
    amountPaise: input.amount,
    method: input.method,
    reference: input.reference,
    notes: input.notes,
    paidOn: input.paidOn,
  });
}

async function getPayment(tx: Tx, ctx: GymContext, paymentId: string) {
  const p = await tx.payments.byId(paymentId);
  if (!p) throw notFound("Payment not found.");
  return withId(p);
}

async function refundedSoFar(tx: Tx, ctx: GymContext, paymentId: string) {
  const [r] = await tx.payments
    .aggregate<{ n: number }>([{ $match: { refundOfId: paymentId, status: "completed" } }, { $group: { _id: null, n: { $sum: "$amountPaise" } } }])
    .toArray();
  return r?.n ?? 0;
}

/** Records money returned to a member. The original payment stays on record. */
export async function refundPayment(tx: Tx, ctx: GymContext, paymentId: string, input: z.output<typeof refundSchema>) {
  requirePermission(ctx, "payments.void");
  const original = await getPayment(tx, ctx, paymentId);
  if (original.kind !== "payment" || original.status !== "completed") throw badRequest("Only completed payments can be refunded.");
  if (original.gateway) {
    throw badRequest("Online payments are refunded through FITO support, so the refund also comes back out of your settlement. Contact FITO support with the receipt number.");
  }
  const refundable = original.amountPaise - (await refundedSoFar(tx, ctx, paymentId));
  if (input.amount <= 0 || input.amount > refundable) {
    throw badRequest(`You can refund up to ₹${(refundable / 100).toLocaleString("en-IN")}.`, { fieldErrors: { amount: "Too much" } });
  }
  const today = gymToday(ctx);
  const row = await tx.payments.insertOne({
    ...paymentDefaults(),
    memberId: original.memberId,
    membershipId: original.membershipId,
    refundOfId: original.id,
    // A refund gives back tax at the rate it was paid with.
    gstRatePercent: original.gstRatePercent ?? null,
    kind: "refund",
    amountPaise: input.amount,
    method: input.method,
    paidAt: new Date(),
    paidOn: today,
    reference: null,
    notes: input.reason,
    receiptNumber: await nextReceiptNumber(tx, ctx, today),
    recordedByUserId: ctx.user.id,
  });
  await audit(tx, ctx, "payment.refund", "payment", row._id, { of: paymentId, amount: input.amount, reason: input.reason });
  return withId(row);
}

/** Marks a payment entered by mistake as void (it no longer counts anywhere). */
export async function voidPayment(tx: Tx, ctx: GymContext, paymentId: string, reason: string) {
  requirePermission(ctx, "payments.void");
  const p = await getPayment(tx, ctx, paymentId);
  if (p.status !== "completed") throw conflict("This payment is already void.");
  if (p.kind === "payment" && (await refundedSoFar(tx, ctx, paymentId)) > 0) {
    throw conflict("This payment has refunds. Void the refunds first.");
  }
  await tx.payments.updateOne({ _id: p.id }, { $set: { status: "void", voidReason: reason, voidedAt: new Date(), voidedByUserId: ctx.user.id } });
  await audit(tx, ctx, "payment.void", "payment", p.id, { reason });
}

/** Staff names by user id (staff records, not user accounts). */
export async function staffNamesByUser(tx: Tx, userIds: (string | null)[]) {
  const ids = [...new Set(userIds.filter((x): x is string => Boolean(x)))];
  if (ids.length === 0) return new Map<string, string>();
  const rows = await tx.gymStaff.find({ userId: { $in: ids } }, { projection: { userId: 1, fullName: 1 } }).toArray();
  return new Map(rows.map((r) => [r.userId!, r.fullName]));
}

const signed = { $cond: [{ $eq: ["$kind", "payment"] }, "$amountPaise", { $multiply: ["$amountPaise", -1] }] };

export async function listPayments(tx: Tx, ctx: GymContext, query: PaymentListQuery) {
  requirePermission(ctx, "payments.view");
  const today = gymToday(ctx);
  const from = query.from ?? `${today.slice(0, 8)}01`;
  const to = query.to ?? today;
  if (to < from) throw badRequest("The end date is before the start date.");
  const where: Record<string, unknown> = { paidOn: { $gte: from, $lte: to }, ...(query.method ? { method: query.method } : {}) };

  const rows = await tx.payments
    .find(where)
    .sort({ paidAt: -1 })
    .skip((query.page - 1) * query.pageSize)
    .limit(query.pageSize)
    .toArray();
  const memberIds = [...new Set(rows.map((r) => r.memberId))];
  const membershipIds = [...new Set(rows.map((r) => r.membershipId).filter((x): x is string => Boolean(x)))];
  const memberRows = new Map(
    (await tx.members.find({ _id: { $in: memberIds } }, { projection: { fullName: 1, memberCode: 1 } }).toArray()).map((m) => [m._id, m]),
  );
  const planNames = new Map(
    (await tx.memberships.find({ _id: { $in: membershipIds } }, { projection: { planName: 1 } }).toArray()).map((m) => [m._id, m.planName]),
  );
  const staffNames = await staffNamesByUser(tx, rows.map((r) => r.recordedByUserId));
  const items = rows.map((p) => ({
    id: p._id,
    kind: p.kind,
    amountPaise: p.amountPaise,
    method: p.method,
    status: p.status,
    paidAt: p.paidAt,
    receiptNumber: p.receiptNumber,
    reference: p.reference,
    notes: p.notes,
    memberId: p.memberId,
    memberName: memberRows.get(p.memberId)?.fullName ?? "",
    memberCode: memberRows.get(p.memberId)?.memberCode ?? "",
    planName: p.membershipId ? (planNames.get(p.membershipId) ?? null) : null,
    recordedBy: p.recordedByUserId ? (staffNames.get(p.recordedByUserId) ?? null) : null,
  }));

  const totalsRows = await tx.payments
    .aggregate<{ _id: { method: PaymentMethod; kind: string }; amount: number }>([
      { $match: { ...where, status: "completed" } },
      { $group: { _id: { method: "$method", kind: "$kind" }, amount: { $sum: "$amountPaise" } } },
    ])
    .toArray();
  const count = await tx.payments.countDocuments(where);

  const byMethod: Partial<Record<PaymentMethod, number>> = {};
  let collected = 0;
  let refunded = 0;
  for (const t of totalsRows) {
    const { method, kind } = t._id;
    if (kind === "payment") {
      collected += t.amount;
      byMethod[method] = (byMethod[method] ?? 0) + t.amount;
    } else {
      refunded += t.amount;
      byMethod[method] = (byMethod[method] ?? 0) - t.amount;
    }
  }
  return { from, to, items, total: count, page: query.page, pageSize: query.pageSize, collected, refunded, net: collected - refunded, byMethod };
}

/** Collections for today and this month, plus total outstanding dues. */
export async function paymentSummary(tx: Tx, ctx: GymContext) {
  requirePermission(ctx, "payments.view");
  const today = gymToday(ctx);
  const monthStart = `${today.slice(0, 8)}01`;
  const [row] = await tx.payments
    .aggregate<{ today: number; month: number; todayCount: number }>([
      { $match: { status: "completed", paidOn: { $gte: monthStart, $lte: today } } },
      {
        $group: {
          _id: null,
          month: { $sum: signed },
          today: { $sum: { $cond: [{ $eq: ["$paidOn", today] }, signed, 0] } },
          todayCount: { $sum: { $cond: [{ $and: [{ $eq: ["$paidOn", today] }, { $eq: ["$kind", "payment"] }] }, 1, 0] } },
        },
      },
    ])
    .toArray();
  const dues = await duesTotal(tx, ctx);
  return { today: row?.today ?? 0, todayCount: row?.todayCount ?? 0, month: row?.month ?? 0, ...dues };
}

type DueRow = { memberId: string; due: number; oldest: ISODate };

/** Outstanding amount per member across active memberships. */
/** Outstanding amounts per member in the scoped gym (optionally one member). */
export async function duesByMember(tx: Tx, memberId?: string): Promise<DueRow[]> {
  const memberships = await tx.memberships
    .find({ state: "active", totalPaise: { $gt: 0 }, ...(memberId ? { memberId } : {}) }, { projection: { memberId: 1, totalPaise: 1, startDate: 1 } })
    .toArray();
  const paid = await paidByMembership(tx, memberships.map((m) => m._id));
  const by = new Map<string, DueRow>();
  for (const m of memberships) {
    const due = m.totalPaise - (paid.get(m._id) ?? 0);
    if (due <= 0) continue;
    const row = by.get(m.memberId) ?? { memberId: m.memberId, due: 0, oldest: m.startDate };
    row.due += due;
    if (m.startDate < row.oldest) row.oldest = m.startDate;
    by.set(m.memberId, row);
  }
  return [...by.values()];
}

/** Outstanding amount across a member's active memberships. */
export async function duesForMember(tx: Tx, ctx: GymContext, memberId: string): Promise<number> {
  return (await duesByMember(tx, memberId)).reduce((s, r) => s + r.due, 0);
}

export async function duesTotal(tx: Tx, ctx: GymContext) {
  const rows = await duesByMember(tx);
  return { outstanding: rows.reduce((s, r) => s + r.due, 0), membersWithDues: rows.length };
}

export async function listDues(tx: Tx, ctx: GymContext) {
  requirePermission(ctx, "payments.view");
  const rows = (await duesByMember(tx)).sort((a, b) => b.due - a.due).slice(0, 200);
  const members = new Map(
    (await tx.members.find({ _id: { $in: rows.map((r) => r.memberId) } }, { projection: { fullName: 1, memberCode: 1, phone: 1 } }).toArray()).map(
      (m) => [m._id, m],
    ),
  );
  return rows.map((r) => ({
    memberId: r.memberId,
    fullName: members.get(r.memberId)?.fullName ?? "",
    memberCode: members.get(r.memberId)?.memberCode ?? "",
    phone: members.get(r.memberId)?.phone ?? null,
    duePaise: r.due,
    oldest: r.oldest,
  }));
}

/** Daily net collections between two dates (for charts). */
export async function dailyCollections(tx: Tx, ctx: GymContext, from: ISODate, to: ISODate) {
  requirePermission(ctx, "payments.view");
  const rows = await tx.payments
    .aggregate<{ _id: ISODate; net: number }>([
      { $match: { status: "completed", paidOn: { $gte: from, $lte: to } } },
      { $group: { _id: "$paidOn", net: { $sum: signed } } },
    ])
    .toArray();
  const byDay = new Map(rows.map((r) => [r._id, r.net]));
  const out: { day: ISODate; net: number }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push({ day: d, net: byDay.get(d) ?? 0 });
  return out;
}

/** Everything a receipt needs. Members may open their own receipts. */
export async function getReceipt(tx: Tx, ctx: GymContext, paymentId: string) {
  const p = await getPayment(tx, ctx, paymentId);
  if (ctx.memberId !== p.memberId && !ctx.permissions.has("payments.view")) throw forbidden();
  const member = await tx.members.byId(p.memberId);
  const membership = p.membershipId ? await tx.memberships.byId(p.membershipId) : null;
  const gym = await tx.gyms.findOne({ _id: ctx.gym.id });
  const recordedBy = p.recordedByUserId ? (await staffNamesByUser(tx, [p.recordedByUserId])).get(p.recordedByUserId) : null;
  const balance = membership ? await membershipBalance(tx, ctx, membership._id) : null;
  return {
    payment: p,
    member: withId(member!),
    membership: membership ? withId(membership) : null,
    gym: withId(gym!),
    recordedBy: recordedBy ?? null,
    balance,
  };
}
export type ReceiptData = Awaited<ReturnType<typeof getReceipt>>;
