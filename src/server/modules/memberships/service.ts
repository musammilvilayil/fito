import "server-only";
import type { z } from "zod";
import { addDays, diffDays, type ISODate } from "@/shared/dates";
import { periodEnd, renewalStart } from "@/shared/membership";
import { rupeesToPaise } from "@/shared/money";
import { priceBreakdown, type cancelMembershipSchema, type freezeSchema, type sellMembershipSchema, type unfreezeSchema } from "@/shared/schemas/billing";
import { requirePermission, type GymContext } from "../../auth/context";
import { withId, type Tx } from "../../db/scope";
import { badRequest, conflict, forbidden, notFound } from "../../errors";
import { audit } from "../audit";
import { getMember, gymToday } from "../members/service";
import { getPlan } from "../plans/service";
import { insertPayment, paidByMembership } from "../payments/service";

export type MembershipRow = Awaited<ReturnType<typeof listMemberMemberships>>[number];

export async function listMemberMemberships(tx: Tx, ctx: GymContext, memberId: string) {
  if (ctx.memberId !== memberId && !ctx.permissions.has("payments.view") && !ctx.permissions.has("memberships.manage")) {
    throw forbidden();
  }
  const rows = (await tx.memberships.find({ memberId }).sort({ startDate: -1 }).toArray()).map(withId);
  const paidMap = await paidByMembership(tx, rows.map((r) => r.id));
  const today = gymToday(ctx);
  return rows.map((m) => {
    const paidPaise = paidMap.get(m.id) ?? 0;
    const outstanding = m.state === "cancelled" ? 0 : Math.max(0, m.totalPaise - paidPaise);
    const phase =
      m.state === "cancelled"
        ? "cancelled"
        : m.frozenSince
          ? "frozen"
          : m.startDate > today
            ? "upcoming"
            : m.endDate < today
              ? "ended"
              : "current";
    return { ...m, paidPaise, outstandingPaise: outstanding, phase };
  });
}

async function getMembership(tx: Tx, ctx: GymContext, membershipId: string) {
  const m = await tx.memberships.byId(membershipId);
  if (!m) throw notFound("Membership not found.");
  return withId(m);
}

/** Latest end date across the member's active memberships (null if none). */
async function validUntil(tx: Tx, ctx: GymContext, memberId: string): Promise<{ id: string; endDate: ISODate } | null> {
  const row = await tx.memberships.findOne({ memberId, state: "active" }, { sort: { endDate: -1 }, projection: { endDate: 1 } });
  return row ? { id: row._id, endDate: row.endDate } : null;
}

function parseDiscount(input: z.output<typeof sellMembershipSchema>) {
  const raw = input.discountValue === null || input.discountValue === undefined ? "" : String(input.discountValue).trim();
  if (raw === "" || raw === "0") return { discountPaise: 0, discountPercent: 0 };
  if (input.discountType === "percent") {
    const pct = Number(raw);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      throw badRequest("Discount must be between 0 and 100%.", { fieldErrors: { discountValue: "0–100%" } });
    }
    return { discountPaise: 0, discountPercent: pct };
  }
  const paise = rupeesToPaise(raw);
  if (paise === null) throw badRequest("Enter the discount as an amount, e.g. 200.", { fieldErrors: { discountValue: "Invalid amount" } });
  return { discountPaise: paise, discountPercent: 0 };
}

/**
 * Sells a new membership or a renewal. Early renewals start the day after the
 * current membership ends; late renewals start today (both overridable).
 * Optionally records the payment and issues a receipt in the same step.
 */
export async function sellMembership(tx: Tx, ctx: GymContext, input: z.output<typeof sellMembershipSchema>) {
  requirePermission(ctx, "memberships.manage");
  return createMembership(tx, ctx, input);
}

/**
 * Creates a membership (and optional payment). Callers check who may do
 * this: staff through sellMembership, a member's own online renewal once
 * the gateway confirmed the payment.
 */
export async function createMembership(tx: Tx, ctx: GymContext, input: z.output<typeof sellMembershipSchema>) {
  const member = await getMember(tx, ctx, input.memberId);
  if (member.status === "inactive") throw badRequest("Reactivate this member before selling a membership.");
  const plan = await getPlan(tx, ctx, input.planId);
  if (!plan.isActive) throw badRequest("This plan is archived. Choose an active plan.");

  const today = gymToday(ctx);
  const current = await validUntil(tx, ctx, member.id);
  const startDate = input.startDate ?? renewalStart(current?.endDate ?? null, today);
  const endDate = periodEnd(startDate, plan.durationUnit, plan.durationValue);

  const overlapping = await tx.memberships
    .find({ memberId: member.id, state: "active", startDate: { $lte: endDate }, endDate: { $gte: startDate } }, { projection: { startDate: 1, endDate: 1 } })
    .toArray();
  if (overlapping.length > 0) {
    const o = overlapping[0]!;
    throw conflict(`This overlaps an existing membership (${o.startDate} to ${o.endDate}). Start it on ${addDays(o.endDate, 1)} or later.`, {
      fieldErrors: { startDate: "Overlaps an existing membership" },
    });
  }

  const { discountPaise, discountPercent } = parseDiscount(input);
  const breakdown = priceBreakdown({
    pricePaise: plan.pricePaise,
    admissionFeePaise: plan.admissionFeePaise,
    chargeAdmission: input.chargeAdmission,
    discountType: input.discountType,
    discountPaise,
    discountPercent,
  });
  if (breakdown.discount > breakdown.subtotal) {
    throw badRequest("Discount can't be more than the price.", { fieldErrors: { discountValue: "More than the price" } });
  }
  if (input.payNow && input.payment && input.payment.amount > breakdown.total) {
    throw badRequest("Payment is more than the amount due.", { fieldErrors: { "payment.amount": "More than the amount due" } });
  }

  const now = new Date();
  const created = await tx.memberships.insertOne({
      memberId: member.id,
      planId: plan.id,
      planName: plan.name,
      durationUnit: plan.durationUnit,
      durationValue: plan.durationValue,
      kind: current ? "renewal" : "new",
      startDate,
      endDate,
      pricePaise: breakdown.price,
      admissionFeePaise: breakdown.admission,
      discountPaise: breakdown.discount,
      totalPaise: breakdown.total,
      discountNote: input.discountNote ?? null,
      state: "active",
      frozenSince: null,
      totalFrozenDays: 0,
      renewedFromId: current?.id ?? null,
      cancelledAt: null,
      cancelReason: null,
      createdByUserId: ctx.user.id,
      createdAt: now,
      updatedAt: now,
    });
  const ms = withId(created);
  await audit(tx, ctx, current ? "membership.renew" : "membership.sell", "membership", ms.id, {
    plan: plan.name,
    total: breakdown.total,
    discount: breakdown.discount,
  });

  let payment: Awaited<ReturnType<typeof insertPayment>> | null = null;
  if (input.payNow && input.payment && input.payment.amount > 0) {
    payment = await insertPayment(tx, ctx, {
      memberId: member.id,
      membershipId: ms.id,
      amountPaise: input.payment.amount,
      method: input.payment.method,
      reference: input.payment.reference,
      notes: null,
      paidOn: null,
    });
  }
  return { membership: ms, payment };
}

export async function freezeMembership(tx: Tx, ctx: GymContext, membershipId: string, input: z.output<typeof freezeSchema>) {
  requirePermission(ctx, "memberships.manage");
  const m = await getMembership(tx, ctx, membershipId);
  const today = gymToday(ctx);
  const start = input.startDate ?? today;
  if (m.state !== "active") throw badRequest("Only active memberships can be frozen.");
  if (m.frozenSince) throw conflict("This membership is already frozen.");
  if (start > today) throw badRequest("A freeze can't start in the future.", { fieldErrors: { startDate: "Today or earlier" } });
  if (start < m.startDate || start > m.endDate) {
    throw badRequest("The freeze date must be within the membership period.", { fieldErrors: { startDate: "Outside the membership" } });
  }
  await tx.memberships.updateOne({ _id: m.id }, { $set: { frozenSince: start, updatedAt: new Date() } });
  await tx.membershipFreezes.insertOne({
    membershipId: m.id,
    memberId: m.memberId,
    startDate: start,
    endDate: null,
    reason: input.reason ?? null,
    createdByUserId: ctx.user.id,
    createdAt: new Date(),
  });
  await audit(tx, ctx, "membership.freeze", "membership", m.id, { start, reason: input.reason });
}

/**
 * Ends a freeze. Frozen days are added to the end date, and any later
 * (already-paid) renewals move by the same number of days.
 */
export async function unfreezeMembership(tx: Tx, ctx: GymContext, membershipId: string, input: z.output<typeof unfreezeSchema>) {
  requirePermission(ctx, "memberships.manage");
  const m = await getMembership(tx, ctx, membershipId);
  if (!m.frozenSince) throw badRequest("This membership isn't frozen.");
  const resume = input.resumeDate ?? gymToday(ctx);
  if (resume < m.frozenSince) throw badRequest("Resume date is before the freeze started.", { fieldErrors: { resumeDate: "Before the freeze" } });
  const days = diffDays(m.frozenSince, resume);

  await tx.memberships.updateOne(
    { _id: m.id },
    { $set: { frozenSince: null, endDate: addDays(m.endDate, days), totalFrozenDays: m.totalFrozenDays + days, updatedAt: new Date() } },
  );
  if (days > 0) {
    // Later (already-paid) renewals move by the same number of days.
    const later = await tx.memberships
      .find({ memberId: m.memberId, state: "active", _id: { $ne: m.id }, startDate: { $gt: m.endDate } }, { projection: { startDate: 1, endDate: 1 } })
      .toArray();
    for (const l of later) {
      await tx.memberships.updateOne(
        { _id: l._id },
        { $set: { startDate: addDays(l.startDate, days), endDate: addDays(l.endDate, days), updatedAt: new Date() } },
      );
    }
  }
  await tx.membershipFreezes.updateMany({ membershipId: m.id, endDate: null }, { $set: { endDate: resume } });
  await audit(tx, ctx, "membership.unfreeze", "membership", m.id, { resume, days });
  return { extendedByDays: days, newEndDate: addDays(m.endDate, days) };
}

export async function cancelMembership(tx: Tx, ctx: GymContext, membershipId: string, input: z.output<typeof cancelMembershipSchema>) {
  requirePermission(ctx, "memberships.manage");
  const m = await getMembership(tx, ctx, membershipId);
  if (m.state === "cancelled") throw conflict("This membership is already cancelled.");
  await tx.memberships.updateOne(
    { _id: m.id },
    { $set: { state: "cancelled", frozenSince: null, cancelledAt: new Date(), cancelReason: input.reason ?? null, updatedAt: new Date() } },
  );
  await tx.membershipFreezes.updateMany({ membershipId: m.id, endDate: null }, { $set: { endDate: gymToday(ctx) } });
  await audit(tx, ctx, "membership.cancel", "membership", m.id, { reason: input.reason });
}

export async function listFreezes(tx: Tx, ctx: GymContext, memberId: string) {
  return (await tx.membershipFreezes.find({ memberId }).sort({ startDate: 1 }).toArray()).map(withId);
}

/** Payments recorded against a member (newest first). */
export async function listMemberPayments(tx: Tx, ctx: GymContext, memberId: string) {
  if (ctx.memberId !== memberId && !ctx.permissions.has("payments.view")) throw forbidden();
  return (await tx.payments.find({ memberId }).sort({ paidAt: -1 }).toArray()).map(withId);
}
