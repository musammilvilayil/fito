import "server-only";
import { randomUUID } from "node:crypto";
import { addDays } from "@/shared/dates";
import { sellMembershipSchema } from "@/shared/schemas/billing";
import { autopayPeriod, onlineCharge, settlementDateFor } from "@/shared/settlement";
import { inGym, type GymContext } from "../../auth/context";
import { withScope, type Tx } from "../../db/scope";
import type { AutopayDoc } from "../../db/types";
import { badRequest, conflict, forbidden, notFound } from "../../errors";
import { logger } from "../../logger";
import { audit } from "../audit";
import { createMembership } from "../memberships/service";
import { notifyMember, notifyStaff } from "../notifications/service";
import { GatewayError, paymentGateway, type SubscriptionStatus } from "./gateway";
import { activePlans, gatewayFor, gymDoc, gymFeeTerms, recordOnlinePayment, releaseAt, systemContext } from "./online";

/*
 * Autopay: the member approves a UPI Autopay / card mandate once (a Razorpay
 * subscription) and each renewal is charged automatically.
 *
 *  - The subscription charges the plan price plus FITO's fee. Autopay always
 *    uses the standard fee: the free trial covers one-time payments.
 *  - The first charge is on the day after the member's current membership
 *    ends (or at once if they have none running).
 *  - Each charge (subscription.charged webhook, or the checkout for an
 *    immediate first charge) adds a renewal membership, records the payment
 *    and moves the gym's price to the gym's linked account with a Route
 *    transfer held until the settlement day. Every step is idempotent on the
 *    gateway payment id.
 */

const LIVE: AutopayDoc["status"][] = ["created", "authenticated", "active", "pending", "halted"];

type MemberCtx = GymContext & { memberId: string };

export async function myAutopay(tx: Tx, ctx: MemberCtx) {
  const a = await tx.autopays.findOne({ memberId: ctx.memberId, status: { $in: LIVE } }, { sort: { createdAt: -1 } });
  return a
    ? { id: a._id, planName: a.planName, chargePaise: a.chargePaise, basePaise: a.basePaise, feePaise: a.feePaise, status: a.status, startAt: a.startAt, chargeCount: a.chargeCount, lastChargedAt: a.lastChargedAt }
    : null;
}

/** The first automatic charge: the day after the current membership ends, or now. */
async function firstChargeAt(tx: Tx, memberId: string, today: string): Promise<Date | null> {
  const latest = await tx.memberships.findOne({ memberId, state: "active", endDate: { $gte: today } }, { sort: { endDate: -1 }, projection: { endDate: 1 } });
  if (!latest) return null;
  return new Date(`${addDays(latest.endDate, 1)}T06:00:00+05:30`);
}

/** Creates the Razorpay plan (once per price) and subscription; returns what the checkout needs. */
export async function startAutopay(ctx: MemberCtx, planId: string) {
  const prep = await inGym(ctx, async (tx) => {
    const gym = await gymDoc(tx, ctx.gym.id);
    const g = gatewayFor(gym);
    if (!g) throw badRequest(`${gym.name} doesn't take online payments yet.`);
    if (await tx.autopays.exists({ memberId: ctx.memberId, status: { $in: ["authenticated", "active", "pending", "halted"] } })) {
      throw conflict("Autopay is already on. Turn it off first to switch plans.");
    }
    const plan = (await activePlans(tx)).find((p) => p._id === planId);
    if (!plan) throw notFound("That plan isn't available. Choose another.");
    const period = autopayPeriod(plan.durationUnit, plan.durationValue);
    if (!period) throw badRequest("This plan is too short for autopay. Pay it each time instead.");
    const fee = gymFeeTerms(gym);
    const charge = onlineCharge(plan.pricePaise, fee.standardFeePercent);
    if (charge.chargePaise < 100) throw badRequest("Autopay starts at ₹1.");
    const startAt = await firstChargeAt(tx, ctx.memberId, fee.today);
    const key = `${period.period}:${period.interval}:${charge.chargePaise}`;
    return { g, gymName: gym.name, plan, period, charge, fee, startAt, key, existingPlanId: plan.gatewayPlanIds?.[key] ?? null };
  });

  const { gateway, account } = prep.g;
  const autopayId = randomUUID();
  let gatewayPlanId = prep.existingPlanId;
  let sub;
  try {
    if (!gatewayPlanId) {
      gatewayPlanId = (
        await gateway.createPlan({
          period: prep.period.period,
          interval: prep.period.interval,
          amountPaise: prep.charge.chargePaise,
          name: `${prep.gymName} · ${prep.plan.name}`,
          notes: { gym_id: ctx.gym.id, plan_id: planId },
        })
      ).id;
      const planKey = `gatewayPlanIds.${prep.key}`;
      await inGym(ctx, (tx) => tx.membershipPlans.updateOne({ _id: planId }, { $set: { [planKey]: gatewayPlanId } } as never));
    }
    sub = await gateway.createSubscription({
      planId: gatewayPlanId,
      totalCount: prep.period.totalCount,
      startAt: prep.startAt,
      notes: { gym_id: ctx.gym.id, member_id: ctx.memberId, fito_autopay_id: autopayId },
    });
  } catch (err) {
    if (err instanceof GatewayError) throw badRequest("The payment service couldn't set up autopay. Please try again in a minute.");
    throw err;
  }
  const now = new Date();
  await inGym(ctx, (tx) =>
    tx.autopays.insertOne({
      _id: autopayId,
      memberId: ctx.memberId,
      userId: ctx.user.id,
      planId,
      planName: prep.plan.name,
      basePaise: prep.charge.basePaise,
      feePaise: prep.charge.feePaise,
      chargePaise: prep.charge.chargePaise,
      feePercent: prep.fee.standardFeePercent,
      gateway: gateway.name,
      gatewayPlanId: gatewayPlanId!,
      gatewaySubscriptionId: sub.id,
      linkedAccountId: account,
      status: "created",
      startAt: prep.startAt ?? now,
      chargeCount: 0,
      lastChargedAt: null,
      cancelledAt: null,
      createdAt: now,
      updatedAt: now,
    } as never),
  );
  return {
    autopayId,
    provider: gateway.name,
    key: gateway.publicKey,
    subscriptionId: sub.id,
    chargePaise: prep.charge.chargePaise,
    startsNow: !prep.startAt,
    startAt: (prep.startAt ?? now).toISOString(),
    description: `${prep.plan.name} autopay`,
    gymName: prep.gymName,
    prefill: { name: ctx.user.fullName, email: ctx.user.email ?? undefined, contact: ctx.user.phone ?? undefined },
    notes: { gym_id: ctx.gym.id, fito_autopay_id: autopayId },
  };
}

/** The member approved the mandate in the checkout. An immediate first charge is recorded at once. */
export async function confirmAutopay(ctx: MemberCtx, input: { autopayId: string; gatewayPaymentId: string; signature: string }) {
  const gateway = paymentGateway();
  if (!gateway) throw badRequest("Online payments are off.");
  const a = await inGym(ctx, (tx) => tx.autopays.findOne({ _id: input.autopayId, memberId: ctx.memberId }));
  if (!a) throw notFound("Autopay not found.");
  if (!gateway.verifySubscriptionCheckout({ subscriptionId: a.gatewaySubscriptionId, paymentId: input.gatewayPaymentId, signature: input.signature })) {
    throw forbidden("Autopay couldn't be verified. Please try again.");
  }
  const remote = await gateway.fetchSubscription(a.gatewaySubscriptionId);
  await setStatus(ctx.gym.id, a.gatewaySubscriptionId, remote.status === "created" ? "authenticated" : remote.status);
  const payment = await gateway.fetchPayment(input.gatewayPaymentId);
  // Only the first cycle's charge (not the small mandate authorisation) is a membership payment.
  if (payment.status === "captured" && payment.amountPaise === a.chargePaise && a.startAt.getTime() <= Date.now() + 60_000) {
    await recordAutopayCharge(ctx.gym.id, a.gatewaySubscriptionId, input.gatewayPaymentId);
  }
  return inGym(ctx, (tx) => myAutopay(tx, ctx));
}

export async function stopAutopay(ctx: MemberCtx) {
  const gateway = paymentGateway();
  const a = await inGym(ctx, (tx) => tx.autopays.findOne({ memberId: ctx.memberId, status: { $in: LIVE } }, { sort: { createdAt: -1 } }));
  if (!a) throw notFound("Autopay isn't on.");
  if (gateway) {
    try {
      await gateway.cancelSubscription(a.gatewaySubscriptionId);
    } catch (err) {
      // A subscription never authorised can't be cancelled at Razorpay; it simply expires.
      if (!(err instanceof GatewayError) || a.status !== "created") throw err;
    }
  }
  await inGym(ctx, async (tx) => {
    await tx.autopays.updateOne({ _id: a._id }, { $set: { status: "cancelled", cancelledAt: new Date(), updatedAt: new Date() } });
    await audit(tx, ctx, "autopay.stop", "member", ctx.memberId);
  });
  return { status: "cancelled" as const };
}

async function setStatus(gymId: string, gatewaySubscriptionId: string, status: SubscriptionStatus) {
  await withScope({ gymId }, (tx) =>
    tx.autopays.updateOne(
      { gatewaySubscriptionId, status: { $nin: ["cancelled", "completed"] } },
      { $set: { status, updatedAt: new Date(), ...(status === "cancelled" ? { cancelledAt: new Date() } : {}) } },
    ),
  );
}

/** Webhook: subscription.authenticated / activated / charged / pending / halted / cancelled / completed. */
export async function applySubscriptionEvent(gymId: string, gatewaySubscriptionId: string, event: string, paymentId: string | null) {
  const status = event.slice("subscription.".length);
  if (status === "charged" && paymentId) {
    await recordAutopayCharge(gymId, gatewaySubscriptionId, paymentId);
    return;
  }
  const map: Record<string, SubscriptionStatus> = {
    authenticated: "authenticated",
    activated: "active",
    pending: "pending",
    halted: "halted",
    cancelled: "cancelled",
    completed: "completed",
  };
  if (map[status]) await setStatus(gymId, gatewaySubscriptionId, map[status]!);
  if (status === "halted" || status === "pending") {
    await withScope({ gymId }, async (tx) => {
      const a = await tx.autopays.findOne({ gatewaySubscriptionId });
      if (!a) return;
      const gym = await gymDoc(tx, gymId);
      const ctx = systemContext(gym, { id: a.userId, fullName: "Member" }, a.memberId);
      await notifyMember(tx, ctx, a.memberId, {
        type: "autopay.failed",
        title: status === "halted" ? "Autopay stopped after failed charges" : "Your autopay charge didn't go through",
        body: status === "halted" ? "Pay your renewal in the app or at the front desk." : "Razorpay will try again. Check your bank or UPI app.",
        link: "/me/pay",
      });
    });
  }
}

/**
 * One autopay charge: renewal membership + payment in the gym's books, then
 * the Route transfer of the gym's price, held until the settlement day.
 */
export async function recordAutopayCharge(gymId: string, gatewaySubscriptionId: string, gatewayPaymentId: string) {
  const gateway = paymentGateway();
  if (!gateway) throw badRequest("Online payments are off.");
  const payment = await gateway.fetchPayment(gatewayPaymentId);

  const result = await withScope({ gymId }, async (tx) => {
    const a = await tx.autopays.findOne({ gatewaySubscriptionId });
    if (!a) throw notFound("Autopay not found.");
    const done = await tx.onlineOrders.findOne({ gatewayPaymentId });
    if (done) return { order: done, a, created: false };
    if (payment.status !== "captured") return { order: null, a, created: false };
    if (payment.amountPaise !== a.chargePaise) {
      logger.error("autopay_amount_mismatch", { autopayId: a._id, expected: a.chargePaise, got: payment.amountPaise });
      throw badRequest("Autopay amount doesn't match.");
    }
    const gym = await gymDoc(tx, gymId);
    const user = await tx.users.findOne({ _id: a.userId }, { projection: { fullName: 1 } });
    const ctx = systemContext(gym, { id: a.userId, fullName: user?.fullName ?? "Member" }, a.memberId);
    const terms = gymFeeTerms(gym);
    const settleOn = settlementDateFor(terms.today, terms.settlementDay, terms.settlementSchedule);

    const created = await createMembership(
      tx,
      ctx,
      sellMembershipSchema.parse({ memberId: a.memberId, planId: a.planId, chargeAdmission: false, payNow: false, discountType: "amount" }),
    );
    // A plan price changed since autopay started: the membership follows what was actually charged.
    if (created.membership.totalPaise !== a.basePaise) {
      await tx.memberships.updateOne({ _id: created.membership.id }, { $set: { totalPaise: a.basePaise, pricePaise: a.basePaise, discountPaise: 0, admissionFeePaise: 0 } });
    }
    const recorded = await recordOnlinePayment(tx, ctx, {
      memberId: a.memberId,
      membershipId: created.membership.id,
      basePaise: a.basePaise,
      feePaise: a.feePaise,
      gateway: a.gateway,
      gatewayPaymentId,
      method: payment.method,
      settleOn,
    });
    const now = new Date();
    const orderId = randomUUID();
    await tx.onlineOrders.insertOne({
      _id: orderId,
      memberId: a.memberId,
      userId: a.userId,
      purpose: "autopay",
      autopayId: a._id,
      membershipId: created.membership.id,
      planId: a.planId,
      amountPaise: a.chargePaise,
      platformFeePaise: a.feePaise,
      gymSharePaise: a.basePaise,
      feePercent: a.feePercent,
      trial: false,
      gatewayFeePaise: payment.feePaise,
      transferError: null,
      gateway: a.gateway,
      gatewayOrderId: payment.orderId ?? `autopay:${gatewayPaymentId}`,
      linkedAccountId: a.linkedAccountId,
      status: "paid",
      gatewayPaymentId,
      paymentId: recorded.id,
      transferId: null,
      settleOn,
      failureReason: null,
      createdAt: now,
      paidAt: now,
    } as never);
    await tx.autopays.updateOne({ _id: a._id }, { $set: { status: "active", lastChargedAt: now, updatedAt: now }, $inc: { chargeCount: 1 } });
    const amount = `₹${(a.basePaise / 100).toLocaleString("en-IN")}`;
    await notifyStaff(tx, gymId, ["owner", "manager", "receptionist"], {
      type: "payment.online",
      title: `${user?.fullName ?? "A member"} renewed by autopay (${amount})`,
      body: `${a.planName} until ${created.membership.endDate}. Settles to your bank on ${settleOn}.`,
      link: `/members/${a.memberId}`,
    });
    await notifyMember(tx, ctx, a.memberId, {
      type: "payment.online",
      title: `Autopay renewed ${a.planName}`,
      body: `₹${(a.chargePaise / 100).toLocaleString("en-IN")} charged. Receipt ${recorded.receiptNumber}.`,
      link: "/me/profile",
    });
    await audit(tx, ctx, "payment.autopay", "payment", recorded.id, { autopay: a._id });
    return { order: { _id: orderId, settleOn }, a, created: true };
  });

  if (result.created && result.order) {
    try {
      const t = await gateway.transferPayment(gatewayPaymentId, {
        account: result.a.linkedAccountId,
        amountPaise: result.a.basePaise,
        onHoldUntil: releaseAt(result.order.settleOn),
        notes: { gym_id: gymId, fito_autopay_id: result.a._id },
      });
      await withScope({ gymId }, (tx) => tx.onlineOrders.updateOne({ _id: result.order!._id }, { $set: { transferId: t.id } }));
    } catch (err) {
      logger.error("autopay_transfer_failed", { gymId, error: (err as Error).message });
      await withScope({ gymId }, (tx) => tx.onlineOrders.updateOne({ _id: result.order!._id }, { $set: { transferError: (err as Error).message.slice(0, 200) } }));
    }
  }
  return { recorded: result.created };
}
