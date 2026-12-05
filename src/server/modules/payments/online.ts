import "server-only";
import { randomUUID } from "node:crypto";
import { todayIn, type ISODate } from "@/shared/dates";
import { sellMembershipSchema, priceBreakdown } from "@/shared/schemas/billing";
import { settlementDateFor, splitOnlinePayment } from "@/shared/settlement";
import { inGym, requirePermission, type GymContext } from "../../auth/context";
import { ROLE_PERMISSIONS } from "@/shared/permissions";
import type { SessionInfo } from "../../auth/session";
import { withScope, type Tx } from "../../db/scope";
import type { GymDoc, OnlineOrderDoc } from "../../db/types";
import { env } from "../../env";
import { badRequest, conflict, forbidden, notFound } from "../../errors";
import { logger } from "../../logger";
import { audit, auditPlatform } from "../audit";
import { createMembership } from "../memberships/service";
import { notifyMember, notifyStaff } from "../notifications/service";
import { insertPayment, paidByMembership } from "./service";
import { GatewayError, paymentGateway, type PaymentGateway } from "./gateway";

/*
 * Members pay online through Razorpay Route.
 *
 *  1. The member picks dues or a renewal; FITO creates a Razorpay order with
 *     one transfer: the gym's share (amount minus FITO's fee) to the gym's
 *     linked account, on hold until the settlement day.
 *  2. Razorpay Checkout takes the payment; the browser sends back the
 *     payment id and signature. FITO checks the signature AND asks Razorpay
 *     that the payment is captured for the right order and amount before
 *     recording it. The `order.paid` / `payment.captured` webhook does the
 *     same, so a closed browser still completes the payment. Recording is
 *     idempotent (unique gateway payment id).
 *  3. On the settlement day Razorpay releases the held transfers to each
 *     gym's bank account. FITO shows owners what's scheduled and released.
 */

export const PAYOUT_STATUS_LABELS: Record<string, string> = {
  requested: "Requested",
  active: "Active",
  paused: "Paused",
};

export function onlineTerms() {
  const e = env();
  return { feePercent: e.PLATFORM_FEE_PERCENT, settlementDay: e.SETTLEMENT_DAY };
}

async function gymDoc(tx: Tx, gymId: string) {
  const gym = await tx.gyms.findOne({ _id: gymId });
  if (!gym) throw notFound("Gym not found.");
  return gym;
}

function gatewayFor(gym: Pick<GymDoc, "payouts">): { gateway: PaymentGateway; account: string } | null {
  const gateway = paymentGateway();
  const p = gym.payouts;
  if (!gateway || !p || p.status !== "active" || !p.razorpayAccountId) return null;
  return { gateway, account: p.razorpayAccountId };
}

/** Whether members of this gym can pay online right now. */
export async function onlineEnabled(tx: Tx, gymId: string) {
  return Boolean(gatewayFor(await gymDoc(tx, gymId)));
}

/* -------------------------------------------------------------- member */

/** What the member can pay online: dues per membership, and plans to renew with. */
export async function memberPayOptions(tx: Tx, ctx: GymContext & { memberId: string }) {
  const gym = await gymDoc(tx, ctx.gym.id);
  const enabled = Boolean(gatewayFor(gym));
  const memberships = await tx.memberships
    .find({ memberId: ctx.memberId, state: { $ne: "cancelled" } }, { projection: { planName: 1, totalPaise: 1, startDate: 1, endDate: 1 } })
    .sort({ startDate: -1 })
    .limit(20)
    .toArray();
  const paid = await paidByMembership(tx, memberships.map((m) => m._id));
  const dues = memberships
    .map((m) => ({ membershipId: m._id, planName: m.planName, startDate: m.startDate, endDate: m.endDate, duePaise: m.totalPaise - (paid.get(m._id) ?? 0) }))
    .filter((d) => d.duePaise > 0);
  const hasAny = await tx.memberships.exists({ memberId: ctx.memberId });
  const plans = await activePlans(tx);
  const renewals = plans.map((p) => {
    const b = quote(p, !hasAny);
    return { planId: p._id, name: p.name, durationUnit: p.durationUnit, durationValue: p.durationValue, totalPaise: b.total, admissionPaise: b.admission };
  });
  const recent = await tx.onlineOrders.find({ memberId: ctx.memberId, status: "paid" }).sort({ paidAt: -1 }).limit(5).toArray();
  return {
    enabled,
    gymName: gym.name,
    dues,
    renewals,
    recent: recent.map((o) => ({ id: o._id, amountPaise: o.amountPaise, purpose: o.purpose, paidAt: o.paidAt })),
  };
}

/** Plans members can renew with online (a member can't read the staff plan list). */
async function activePlans(tx: Tx) {
  const plans = await tx.membershipPlans.find({ isActive: true }).toArray();
  return plans.sort((a, b) => a.sortOrder - b.sortOrder || a.durationValue - b.durationValue);
}

function quote(plan: { pricePaise: number; admissionFeePaise: number }, chargeAdmission: boolean) {
  return priceBreakdown({
    pricePaise: plan.pricePaise,
    admissionFeePaise: plan.admissionFeePaise,
    chargeAdmission,
    discountType: "amount",
    discountPaise: 0,
    discountPercent: 0,
  });
}

export type OrderRequest = { purpose: "dues"; membershipId: string } | { purpose: "renewal"; planId: string };

/**
 * Step 1: the amount and split, decided inside the gym. The gateway call
 * happens outside the database transaction (see createOnlineOrder).
 */
async function priceOrder(tx: Tx, ctx: GymContext & { memberId: string }, req: OrderRequest) {
  const gym = await gymDoc(tx, ctx.gym.id);
  const g = gatewayFor(gym);
  if (!g) throw badRequest(`${gym.name} doesn't take online payments yet. Please pay at the front desk.`);
  const member = await tx.members.findOne({ _id: ctx.memberId }, { projection: { status: 1, fullName: 1 } });
  if (!member) throw notFound("Member not found.");
  if (member.status === "inactive") throw badRequest("Your membership is paused. Please talk to the front desk.");

  let amountPaise: number;
  let membershipId: string | null = null;
  let planId: string | null = null;
  let description: string;
  if (req.purpose === "dues") {
    const m = await tx.memberships.findOne({ _id: req.membershipId, memberId: ctx.memberId });
    if (!m || m.state === "cancelled") throw notFound("Membership not found.");
    const paid = (await paidByMembership(tx, [m._id])).get(m._id) ?? 0;
    amountPaise = m.totalPaise - paid;
    if (amountPaise <= 0) throw conflict("This membership is already fully paid.");
    membershipId = m._id;
    description = `${m.planName} dues`;
  } else {
    const plan = (await activePlans(tx)).find((p) => p._id === req.planId);
    if (!plan) throw notFound("That plan isn't available. Choose another.");
    const hasAny = await tx.memberships.exists({ memberId: ctx.memberId });
    amountPaise = quote(plan, !hasAny).total;
    if (amountPaise <= 0) throw badRequest("This plan is free. Ask the front desk to add it.");
    planId = plan._id;
    description = plan.name;
  }
  // Razorpay's minimum is ₹1.
  if (amountPaise < 100) throw badRequest("Online payments start at ₹1. Please pay at the front desk.");
  const terms = onlineTerms();
  const split = splitOnlinePayment(amountPaise, terms.feePercent);
  const today = todayIn(gym.timezone);
  return { g, amountPaise, membershipId, planId, description, split, terms, settleOn: settlementDateFor(today, terms.settlementDay), gymName: gym.name, memberName: member.fullName };
}

/** Noon IST on the settlement day, as Razorpay's on_hold_until. */
function releaseAt(settleOn: ISODate) {
  return new Date(`${settleOn}T12:00:00+05:30`);
}

/** Creates the Razorpay order (with the held transfer) and returns what the checkout needs. */
export async function createOnlineOrder(ctx: GymContext & { memberId: string }, req: OrderRequest) {
  const p = await inGym(ctx, (tx) => priceOrder(tx, ctx, req));
  const orderId = randomUUID();
  let order;
  try {
    order = await p.g.gateway.createOrder({
      amountPaise: p.amountPaise,
      receipt: orderId,
      notes: { fito_order_id: orderId, gym_id: ctx.gym.id, member_id: ctx.memberId, purpose: req.purpose },
      transfer: { account: p.g.account, amountPaise: p.split.gymSharePaise, onHoldUntil: releaseAt(p.settleOn) },
    });
  } catch (err) {
    if (err instanceof GatewayError) throw badRequest("The payment service couldn't start this payment. Please try again in a minute, or pay at the front desk.");
    throw err;
  }
  const now = new Date();
  await inGym(ctx, async (tx) => {
    await tx.onlineOrders.insertOne({
      _id: orderId,
      memberId: ctx.memberId,
      userId: ctx.user.id,
      purpose: req.purpose,
      membershipId: p.membershipId,
      planId: p.planId,
      amountPaise: p.amountPaise,
      platformFeePaise: p.split.platformFeePaise,
      gymSharePaise: p.split.gymSharePaise,
      feePercent: p.terms.feePercent,
      gateway: p.g.gateway.name,
      gatewayOrderId: order.id,
      linkedAccountId: p.g.account,
      status: "created",
      gatewayPaymentId: null,
      paymentId: null,
      transferId: null,
      settleOn: p.settleOn,
      failureReason: null,
      createdAt: now,
      paidAt: null,
    } as never);
  });
  return {
    orderId,
    provider: p.g.gateway.name,
    key: p.g.gateway.publicKey,
    gatewayOrderId: order.id,
    amountPaise: p.amountPaise,
    description: p.description,
    gymName: p.gymName,
    prefill: { name: ctx.user.fullName, email: ctx.user.email ?? undefined, contact: ctx.user.phone ?? undefined },
    notes: { fito_order_id: orderId, gym_id: ctx.gym.id },
  };
}

/* ---------------------------------------------------------- completion */

/** A minimal context to record the payment on the member's behalf (the gateway confirmed it). */
function systemContext(gym: GymDoc, user: { id: string; fullName: string }, memberId: string): GymContext {
  return {
    user: { id: user.id, fullName: user.fullName, email: null, phone: null, isPlatformAdmin: false },
    sessionId: "gateway",
    gym: { id: gym._id, name: gym.name, slug: gym.slug, timezone: gym.timezone, receiptPrefix: gym.receiptPrefix, settings: gym.settings },
    role: "member",
    staffId: null,
    memberId,
    permissions: ROLE_PERMISSIONS.member,
    memberships: [],
  };
}

/**
 * Records a paid order once the gateway confirms it. Safe to call more than
 * once (browser callback and webhook): the second call changes nothing.
 */
export async function completeOnlineOrder(gymId: string, gatewayOrderId: string, gatewayPaymentId: string) {
  const gateway = paymentGateway();
  if (!gateway) throw badRequest("Online payments are off.");
  const payment = await gateway.fetchPayment(gatewayPaymentId);
  if (payment.orderId !== gatewayOrderId) throw badRequest("This payment doesn't belong to that order.");

  const result = await withScope({ gymId }, async (tx) => {
    const order = await tx.onlineOrders.findOne({ gatewayOrderId });
    if (!order) throw notFound("Order not found.");
    if (order.status === "paid") return { order, created: false };
    if (payment.status === "failed") {
      await tx.onlineOrders.updateOne({ _id: order._id, status: "created" }, { $set: { status: "failed", failureReason: "Payment failed", gatewayPaymentId } });
      return { order: { ...order, status: "failed" as const }, created: false };
    }
    if (payment.status !== "captured") return { order, created: false }; // authorized: the webhook finishes it
    if (payment.amountPaise !== order.amountPaise) {
      logger.error("online_payment_amount_mismatch", { orderId: order._id, expected: order.amountPaise, got: payment.amountPaise });
      throw badRequest("The amount paid doesn't match this order. FITO support has been told.");
    }
    const gym = await gymDoc(tx, gymId);
    const user = await tx.users.findOne({ _id: order.userId }, { projection: { fullName: 1 } });
    const ctx = systemContext(gym, { id: order.userId, fullName: user?.fullName ?? "Member" }, order.memberId);

    let membershipId = order.membershipId;
    if (order.purpose === "renewal") {
      const hasAny = await tx.memberships.exists({ memberId: order.memberId });
      const created = await createMembership(
        tx,
        ctx,
        sellMembershipSchema.parse({ memberId: order.memberId, planId: order.planId, chargeAdmission: !hasAny, payNow: false }),
      );
      membershipId = created.membership.id;
    }
    const recorded = await insertPayment(tx, ctx, {
      memberId: order.memberId,
      membershipId: membershipId!,
      amountPaise: order.amountPaise,
      method: "online",
      reference: gatewayPaymentId,
      notes: `Paid online (${payment.method ?? "Razorpay"}). Settles to the gym on ${order.settleOn}.`,
      paidOn: null,
    });
    await tx.payments.updateOne({ _id: recorded.id }, { $set: { gateway: order.gateway, gatewayPaymentId } });
    const now = new Date();
    await tx.onlineOrders.updateOne(
      { _id: order._id },
      { $set: { status: "paid", gatewayPaymentId, paymentId: recorded.id, membershipId, paidAt: now, failureReason: null } },
    );
    const amount = `₹${(order.amountPaise / 100).toLocaleString("en-IN")}`;
    await notifyStaff(tx, gymId, ["owner", "manager", "receptionist"], {
      type: "payment.online",
      title: `${user?.fullName ?? "A member"} paid ${amount} online`,
      body: `Receipt ${recorded.receiptNumber}. Settles to your bank on ${order.settleOn}.`,
      link: `/members/${order.memberId}`,
    });
    await notifyMember(tx, ctx, order.memberId, { type: "payment.online", title: `Payment received: ${amount}`, body: `Receipt ${recorded.receiptNumber}.`, link: "/me/profile" });
    await audit(tx, ctx, "payment.online", "payment", recorded.id, { order: order._id, gateway: order.gateway });
    return { order: { ...order, status: "paid" as const, paymentId: recorded.id, membershipId }, created: true };
  });

  // Remember the Route transfer id for support (best effort; Razorpay creates it on capture).
  if (result.created) {
    try {
      const transfers = await gateway.fetchTransfers(gatewayPaymentId);
      if (transfers[0]) await withScope({ gymId }, (tx) => tx.onlineOrders.updateOne({ gatewayOrderId }, { $set: { transferId: transfers[0]!.id } }));
    } catch (err) {
      logger.warn("online_transfer_lookup_failed", { error: (err as Error).message });
    }
  }
  return { status: result.order.status, paymentId: result.order.paymentId ?? null };
}

/** The member's browser reports a finished checkout. */
export async function confirmCheckout(ctx: GymContext & { memberId: string }, input: { orderId: string; gatewayPaymentId: string; signature: string }) {
  const gateway = paymentGateway();
  if (!gateway) throw badRequest("Online payments are off.");
  const order = await inGym(ctx, (tx) => tx.onlineOrders.findOne({ _id: input.orderId, memberId: ctx.memberId }));
  if (!order) throw notFound("Order not found.");
  if (!gateway.verifyCheckout({ orderId: order.gatewayOrderId, paymentId: input.gatewayPaymentId, signature: input.signature })) {
    throw forbidden("This payment couldn't be verified. If money left your account, it will show up within a few minutes, or contact the gym.");
  }
  return completeOnlineOrder(ctx.gym.id, order.gatewayOrderId, input.gatewayPaymentId);
}

/** Webhook from Razorpay: order.paid / payment.captured / payment.failed. */
export async function handleGatewayWebhook(rawBody: string, signature: string | null) {
  const gateway = paymentGateway();
  if (!gateway || !gateway.verifyWebhook(rawBody, signature)) return { ok: false as const };
  type Entity = { id: string; order_id?: string | null; notes?: Record<string, string> | unknown[] };
  const body = JSON.parse(rawBody) as { event?: string; payload?: { payment?: { entity?: Entity }; order?: { entity?: Entity } } };
  const pay = body.payload?.payment?.entity;
  const ord = body.payload?.order?.entity;
  const notes = (o?: Entity) => (o?.notes && !Array.isArray(o.notes) ? (o.notes as Record<string, string>) : {});
  const gymId = notes(ord).gym_id ?? notes(pay).gym_id;
  const gatewayOrderId = ord?.id ?? pay?.order_id ?? null;
  if (!pay?.id || !gatewayOrderId || !gymId) return { ok: true as const, ignored: true };
  if (!["order.paid", "payment.captured", "payment.failed"].includes(body.event ?? "")) return { ok: true as const, ignored: true };
  try {
    await completeOnlineOrder(gymId, gatewayOrderId, pay.id);
  } catch (err) {
    logger.warn("online_webhook_not_applied", { event: body.event, error: (err as Error).message });
  }
  return { ok: true as const };
}

/* --------------------------------------------------------------- owner */

/** Online payments and settlements for the gym's owner and managers. */
export async function gymPayouts(tx: Tx, ctx: GymContext) {
  requirePermission(ctx, "payments.view");
  const gym = await gymDoc(tx, ctx.gym.id);
  const today = todayIn(gym.timezone);
  const months = await tx.onlineOrders
    .aggregate<{ _id: string; count: number; gross: number; fee: number; share: number }>([
      { $match: { status: "paid" } },
      { $group: { _id: "$settleOn", count: { $sum: 1 }, gross: { $sum: "$amountPaise" }, fee: { $sum: "$platformFeePaise" }, share: { $sum: "$gymSharePaise" } } },
      { $sort: { _id: -1 } },
      { $limit: 24 },
    ])
    .toArray();
  const recent = await tx.onlineOrders.find({ status: "paid" }).sort({ paidAt: -1 }).limit(50).toArray();
  const names = new Map(
    (await tx.members.find({ _id: { $in: [...new Set(recent.map((r) => r.memberId))] } }, { projection: { fullName: 1 } }).toArray()).map((m) => [m._id, m.fullName]),
  );
  const terms = onlineTerms();
  return {
    payouts: gym.payouts ?? null,
    gatewayReady: Boolean(paymentGateway()),
    terms,
    nextSettlement: settlementDateFor(today, terms.settlementDay),
    settlements: months.map((m) => ({
      settleOn: m._id,
      count: m.count,
      grossPaise: m.gross,
      feePaise: m.fee,
      sharePaise: m.share,
      status: m._id <= today ? ("released" as const) : ("scheduled" as const),
    })),
    recent: recent.map((r) => ({
      id: r._id,
      memberId: r.memberId,
      memberName: names.get(r.memberId) ?? "Member",
      amountPaise: r.amountPaise,
      feePaise: r.platformFeePaise,
      sharePaise: r.gymSharePaise,
      purpose: r.purpose,
      paidAt: r.paidAt,
      settleOn: r.settleOn,
      gatewayPaymentId: r.gatewayPaymentId,
    })),
  };
}

/** The owner asks FITO to switch on online payments (FITO sets up the Razorpay linked account and KYC). */
export async function requestOnlinePayments(tx: Tx, ctx: GymContext, contactNote: string | null) {
  requirePermission(ctx, "gym.manage");
  const gym = await gymDoc(tx, ctx.gym.id);
  if (gym.payouts?.status === "active") throw conflict("Online payments are already on for this gym.");
  const now = new Date();
  await tx.gyms.updateOne(
    { _id: gym._id },
    {
      $set: {
        payouts: {
          status: "requested",
          razorpayAccountId: gym.payouts?.razorpayAccountId ?? null,
          requestedAt: now,
          requestedByUserId: ctx.user.id,
          contactNote,
          activatedAt: null,
          updatedByUserId: ctx.user.id,
        },
        updatedAt: now,
      },
    },
  );
  await audit(tx, ctx, "payouts.request", "gym", gym._id);
  return { status: "requested" as const };
}

/* ------------------------------------------------------------ platform */

function requirePlatformAdmin(s: SessionInfo) {
  if (!s.user.isPlatformAdmin) throw forbidden("Only FITO platform administrators can do that.");
}

/** Gyms with online payments requested or set up, and what each is owed. */
export async function platformPayouts(s: SessionInfo) {
  requirePlatformAdmin(s);
  return withScope({ userId: s.user.id }, async (tx) => {
    const gyms = await tx.gyms
      .find({ payouts: { $type: "object" } }, { projection: { name: 1, city: 1, payouts: 1, timezone: 1 } })
      .sort({ name: 1 })
      .toArray();
    // Platform-wide totals across gyms (reviewed escape hatch: platform console only).
    const rows = await tx
      .unscoped("onlineOrders")
      .aggregate<{ _id: { gymId: string; settleOn: string }; count: number; gross: number; fee: number; share: number }>([
        { $match: { status: "paid" } },
        { $group: { _id: { gymId: "$gymId", settleOn: "$settleOn" }, count: { $sum: 1 }, gross: { $sum: "$amountPaise" }, fee: { $sum: "$platformFeePaise" }, share: { $sum: "$gymSharePaise" } } },
        { $sort: { "_id.settleOn": -1 } },
        { $limit: 500 },
      ])
      .toArray();
    const names = new Map(gyms.map((g) => [g._id, g.name]));
    const missing = [...new Set(rows.map((r) => r._id.gymId).filter((id) => !names.has(id)))];
    if (missing.length) for (const g of await tx.gyms.find({ _id: { $in: missing } }, { projection: { name: 1 } }).toArray()) names.set(g._id, g.name);
    const today = todayIn("Asia/Kolkata");
    return {
      gatewayReady: Boolean(paymentGateway()),
      terms: onlineTerms(),
      gyms: gyms.map((g) => ({ id: g._id, name: g.name, city: g.city, payouts: g.payouts! })),
      settlements: rows.map((r) => ({
        gymId: r._id.gymId,
        gymName: names.get(r._id.gymId) ?? "Gym",
        settleOn: r._id.settleOn,
        count: r.count,
        grossPaise: r.gross,
        feePaise: r.fee,
        sharePaise: r.share,
        status: r._id.settleOn <= today ? ("released" as const) : ("scheduled" as const),
      })),
    };
  });
}

/** A platform admin links a gym's Razorpay Route account (created and KYC-verified in the Razorpay dashboard). */
export async function setGymPayoutAccount(s: SessionInfo, gymId: string, input: { razorpayAccountId: string | null; status: "active" | "paused" }) {
  requirePlatformAdmin(s);
  const accountId = input.razorpayAccountId?.trim() || null;
  if (input.status === "active") {
    if (!accountId || !/^acc_[A-Za-z0-9]{10,24}$/.test(accountId)) {
      throw badRequest("Enter the linked account id from Razorpay (it starts with acc_).", { fieldErrors: { razorpayAccountId: "Starts with acc_" } });
    }
    const gateway = paymentGateway();
    if (!gateway) throw badRequest("Online payments aren't configured on this server (Razorpay keys missing).");
    const account = await gateway.fetchLinkedAccount(accountId).catch(() => null);
    if (account && account.status !== "activated") {
      throw badRequest(`Razorpay says this linked account is "${account.status}". Finish its KYC in the Razorpay dashboard first.`);
    }
  }
  return withScope({ userId: s.user.id }, async (tx) => {
    const gym = await gymDoc(tx, gymId);
    const now = new Date();
    await tx.gyms.updateOne(
      { _id: gymId },
      {
        $set: {
          payouts: {
            status: input.status,
            razorpayAccountId: accountId,
            requestedAt: gym.payouts?.requestedAt ?? null,
            requestedByUserId: gym.payouts?.requestedByUserId ?? null,
            contactNote: gym.payouts?.contactNote ?? null,
            activatedAt: input.status === "active" ? (gym.payouts?.activatedAt ?? now) : (gym.payouts?.activatedAt ?? null),
            updatedByUserId: s.user.id,
          },
          updatedAt: now,
        },
      },
    );
    await auditPlatform(tx, s.user.id, `payouts.${input.status}`, "gym", gymId, { account: accountId });
    return { status: input.status };
  });
}

export type { OnlineOrderDoc };
