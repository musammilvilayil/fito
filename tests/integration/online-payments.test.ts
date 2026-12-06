import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { inGym, type GymContext } from "@/server/auth/context";
import { resolveSession } from "@/server/auth/session";
import { resetEnvCache } from "@/server/env";
import { AppError } from "@/server/errors";
import { acceptInvite } from "@/server/modules/auth/service";
import { createMember } from "@/server/modules/members/service";
import { sellMembership } from "@/server/modules/memberships/service";
import { fakeCheckout, fakeSubscriptionCharge, fakeSubscriptionCheckout, fakeWebhookSignature } from "@/server/modules/payments/gateway";
import {
  completeOnlineOrder,
  confirmCheckout,
  createOnlineOrder,
  gymPayouts,
  handleGatewayWebhook,
  memberPayOptions,
  platformPayouts,
  requestOnlinePayments,
  setGymPayoutAccount,
} from "@/server/modules/payments/online";
import { refundPayment } from "@/server/modules/payments/service";
import { createPlan } from "@/server/modules/plans/service";
import { autopayPeriod, onlineCharge, settlementDateFor, trialEndsOn } from "@/shared/settlement";
import { confirmAutopay, myAutopay, applySubscriptionEvent, startAutopay, stopAutopay } from "@/server/modules/payments/autopay";
import { contextFor, meta, newGym, resetDb, testDb, uniquePhone } from "../support/db";

const status = (e: unknown) => (e instanceof AppError ? e.status : String(e));
type MemberCtx = GymContext & { memberId: string };

async function platformAdmin() {
  const { token, userId } = await newGym("Platform HQ");
  await (await testDb()).collection("users").updateOne({ _id: userId } as never, { $set: { isPlatformAdmin: true } });
  return (await resolveSession(token))!;
}

async function setup() {
  const { ctx: owner } = await newGym("Online Gym");
  const plan = await inGym(owner, (tx) =>
    createPlan(tx, owner, { name: "Monthly", description: null, durationUnit: "months", durationValue: 1, price: 100000, admissionFee: 20000, isActive: true }),
  );
  const created = await inGym(owner, (tx) => createMember(tx, owner, { fullName: "Asha Nair", phone: uniquePhone(), email: null } as never));
  const sold = await inGym(owner, (tx) =>
    sellMembership(tx, owner, { memberId: created!.id, planId: plan.id, chargeAdmission: true, discountType: "amount", payNow: false } as never),
  );
  const token = new URL(created!.inviteUrl!).pathname.split("/").pop()!;
  const acc = await acceptInvite({ token, password: "member-pass-1" } as never, null, meta);
  const member = (await contextFor(acc.token!, owner.gym.id)) as MemberCtx;
  return { owner, member, plan, membershipId: sold.membership.id };
}

describe("online payments (Razorpay Route, fake gateway)", () => {
  beforeAll(() => {
    process.env.PAYMENTS_PROVIDER = "fake";
    resetEnvCache();
  });
  afterAll(() => {
    delete process.env.PAYMENTS_PROVIDER;
    resetEnvCache();
  });
  beforeEach(resetDb);

  it("adds 7% on top (₹500 → ₹535), gives 30 trial days and settles on the 5th of the next month", () => {
    expect(onlineCharge(50000, 7)).toEqual({ basePaise: 50000, feePaise: 3500, chargePaise: 53500 });
    expect(onlineCharge(50000, 0)).toEqual({ basePaise: 50000, feePaise: 0, chargePaise: 50000 });
    expect(trialEndsOn("2026-12-01", 30)).toBe("2026-12-30");
    expect(autopayPeriod("months", 1)).toMatchObject({ period: "monthly", interval: 1 });
    expect(autopayPeriod("days", 3)).toBeNull();
    expect(settlementDateFor("2026-12-05", 5)).toBe("2027-01-05");
    expect(settlementDateFor("2027-01-31", 5)).toBe("2027-02-05");
    expect(settlementDateFor("2027-01-31", 5, "daily")).toBe("2027-02-01");
    expect(settlementDateFor("2026-12-31", 5, "daily")).toBe("2027-01-01");
  });

  it("stays off until the owner asks and FITO links a Razorpay account", async () => {
    const { owner, member, membershipId } = await setup();
    const before = await inGym(member, (tx) => memberPayOptions(tx, member));
    expect(before.enabled).toBe(false);
    expect(before.dues).toEqual([expect.objectContaining({ membershipId, duePaise: 120000 })]);
    expect(status(await createOnlineOrder(member, { purpose: "dues", membershipId }).catch((e) => e))).toBe(400);

    await inGym(owner, (tx) => requestOnlinePayments(tx, owner, "Call me after 6 pm"));
    const admin = await platformAdmin();
    expect((await platformPayouts(admin)).gyms).toEqual([expect.objectContaining({ id: owner.gym.id, payouts: expect.objectContaining({ status: "requested" }) })]);
    // Only platform admins, and only a real-looking account id.
    expect(status(await setGymPayoutAccount((await resolveSession((await newGym("X")).token))!, owner.gym.id, { razorpayAccountId: "acc_ABCDEFGHIJ1234", status: "active" }).catch((e) => e))).toBe(403);
    expect(status(await setGymPayoutAccount(admin, owner.gym.id, { razorpayAccountId: "12345", status: "active" }).catch((e) => e))).toBe(400);
    await setGymPayoutAccount(admin, owner.gym.id, { razorpayAccountId: "acc_ABCDEFGHIJ1234", status: "active" });
    expect((await inGym(member, (tx) => memberPayOptions(tx, member))).enabled).toBe(true);
  });

  it("records dues paid online once, holds the gym's share and shows it to the owner", async () => {
    const { owner, member, membershipId } = await setup();
    await inGym(owner, (tx) => requestOnlinePayments(tx, owner, null));
    await setGymPayoutAccount(await platformAdmin(), owner.gym.id, { razorpayAccountId: "acc_ABCDEFGHIJ1234", status: "active" });

    const order = await createOnlineOrder(member, { purpose: "dues", membershipId });
    // The gym is in its free trial: the member pays the price, nothing more.
    expect(order).toMatchObject({ provider: "fake", amountPaise: 120000, basePaise: 120000, feePaise: 0 });
    const checkout = fakeCheckout(order.gatewayOrderId, 120000);

    // A forged signature is refused.
    expect(status(await confirmCheckout(member, { orderId: order.orderId, gatewayPaymentId: checkout.paymentId, signature: "x".repeat(64) }).catch((e) => e))).toBe(403);

    const done = await confirmCheckout(member, { orderId: order.orderId, gatewayPaymentId: checkout.paymentId, signature: checkout.signature });
    expect(done.status).toBe("paid");
    // The webhook arriving afterwards changes nothing.
    const body = JSON.stringify({ event: "order.paid", payload: { order: { entity: { id: order.gatewayOrderId, notes: { gym_id: owner.gym.id } } }, payment: { entity: { id: checkout.paymentId, order_id: order.gatewayOrderId } } } });
    expect(await handleGatewayWebhook(body, "bad")).toEqual({ ok: false });
    expect((await handleGatewayWebhook(body, fakeWebhookSignature(body))).ok).toBe(true);
    await completeOnlineOrder(owner.gym.id, order.gatewayOrderId, checkout.paymentId);

    const db = await testDb();
    const payments = await db.collection("payments").find({ gymId: owner.gym.id, method: "online" }).toArray();
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ amountPaise: 120000, gateway: "fake", gatewayPaymentId: checkout.paymentId });
    expect((await inGym(member, (tx) => memberPayOptions(tx, member))).dues).toEqual([]);

    const p = await inGym(owner, (tx) => gymPayouts(tx, owner));
    expect(p.settlements).toEqual([expect.objectContaining({ count: 1, grossPaise: 120000, feePaise: 0, sharePaise: 120000, status: "scheduled" })]);
    expect(p.recent[0]).toMatchObject({ memberName: "Asha Nair", sharePaise: 120000 });
    expect(p.inTrial).toBe(true);

    // Online payments are refunded by FITO support (the transfer must be reversed too).
    expect(status(await inGym(owner, (tx) => refundPayment(tx, owner, payments[0]!._id as unknown as string, { amount: 1000, method: "cash", reason: "test" } as never)).catch((e) => e))).toBe(400);
  });

  it("renews online: the membership is created only once the payment is confirmed", async () => {
    const { owner, member, plan } = await setup();
    await inGym(owner, (tx) => requestOnlinePayments(tx, owner, null));
    await setGymPayoutAccount(await platformAdmin(), owner.gym.id, { razorpayAccountId: "acc_ABCDEFGHIJ1234", status: "active" });
    const db = await testDb();
    const before = await db.collection("memberships").countDocuments({ gymId: owner.gym.id });

    const order = await createOnlineOrder(member, { purpose: "renewal", planId: plan.id });
    expect(order.amountPaise).toBe(100000); // no admission fee on a renewal
    expect(await db.collection("memberships").countDocuments({ gymId: owner.gym.id })).toBe(before);

    const failed = fakeCheckout(order.gatewayOrderId, 100000, "failed");
    expect((await completeOnlineOrder(owner.gym.id, order.gatewayOrderId, failed.paymentId)).status).toBe("failed");

    const again = await createOnlineOrder(member, { purpose: "renewal", planId: plan.id });
    const ok = fakeCheckout(again.gatewayOrderId, 100000);
    await confirmCheckout(member, { orderId: again.orderId, gatewayPaymentId: ok.paymentId, signature: ok.signature });
    expect(await db.collection("memberships").countDocuments({ gymId: owner.gym.id })).toBe(before + 1);
    const renewed = await db.collection("memberships").findOne({ gymId: owner.gym.id, kind: "renewal" });
    expect(renewed).toMatchObject({ planName: "Monthly", totalPaise: 100000 });
  });

  it("never lets one member pay against another member's order or membership", async () => {
    const { owner, member, membershipId, plan } = await setup();
    await inGym(owner, (tx) => requestOnlinePayments(tx, owner, null));
    await setGymPayoutAccount(await platformAdmin(), owner.gym.id, { razorpayAccountId: "acc_ABCDEFGHIJ1234", status: "active" });
    const other = await inGym(owner, (tx) => createMember(tx, owner, { fullName: "Bala Nair", phone: uniquePhone(), email: null } as never));
    await inGym(owner, (tx) => sellMembership(tx, owner, { memberId: other!.id, planId: plan.id, chargeAdmission: false, discountType: "amount", payNow: false } as never));
    const token = new URL(other!.inviteUrl!).pathname.split("/").pop()!;
    const bala = (await contextFor((await acceptInvite({ token, password: "member-pass-2" } as never, null, meta)).token!, owner.gym.id)) as MemberCtx;

    expect(status(await createOnlineOrder(bala, { purpose: "dues", membershipId }).catch((e) => e))).toBe(404);
    const order = await createOnlineOrder(member, { purpose: "dues", membershipId });
    const c = fakeCheckout(order.gatewayOrderId, order.amountPaise);
    expect(status(await confirmCheckout(bala, { orderId: order.orderId, gatewayPaymentId: c.paymentId, signature: c.signature }).catch((e) => e))).toBe(404);
  });

  it("after the trial the member pays the price plus 7%; the gym's books and transfer get the price", async () => {
    const { owner, member, membershipId } = await setup();
    await inGym(owner, (tx) => requestOnlinePayments(tx, owner, null));
    await setGymPayoutAccount(await platformAdmin(), owner.gym.id, { razorpayAccountId: "acc_ABCDEFGHIJ1234", status: "active" });
    const db = await testDb();
    await db.collection("gyms").updateOne({ _id: owner.gym.id } as never, { $set: { createdAt: new Date(Date.now() - 40 * 86400_000) } });

    const opts = await inGym(member, (tx) => memberPayOptions(tx, member));
    expect(opts).toMatchObject({ inTrial: false, feePercent: 7 });
    expect(opts.dues[0]).toMatchObject({ duePaise: 120000, feePaise: 8400, chargePaise: 128400 });

    const order = await createOnlineOrder(member, { purpose: "dues", membershipId });
    expect(order).toMatchObject({ amountPaise: 128400, basePaise: 120000, feePaise: 8400 });
    const c = fakeCheckout(order.gatewayOrderId, 128400);
    await confirmCheckout(member, { orderId: order.orderId, gatewayPaymentId: c.paymentId, signature: c.signature });
    const pay = await db.collection("payments").findOne({ gymId: owner.gym.id, method: "online" });
    expect(pay).toMatchObject({ amountPaise: 120000 });
    expect((await inGym(member, (tx) => memberPayOptions(tx, member))).dues).toEqual([]);
    const p = await inGym(owner, (tx) => gymPayouts(tx, owner));
    expect(p.settlements[0]).toMatchObject({ grossPaise: 128400, feePaise: 8400, sharePaise: 120000 });
  });

  it("autopay: the member approves a mandate once and each charge renews the membership", async () => {
    const { owner, member, plan, membershipId } = await setup();
    await inGym(owner, (tx) => requestOnlinePayments(tx, owner, null));
    await setGymPayoutAccount(await platformAdmin(), owner.gym.id, { razorpayAccountId: "acc_ABCDEFGHIJ1234", status: "active" });
    const db = await testDb();
    // The current membership was paid at the desk; autopay starts when it ends.
    await db.collection("memberships").updateOne({ _id: membershipId } as never, { $set: { state: "active" } });

    const started = await startAutopay(member, plan.id);
    expect(started).toMatchObject({ provider: "fake", chargePaise: 107000, startsNow: false }); // autopay always carries the 7% fee
    const auth = fakeSubscriptionCheckout(started.subscriptionId);
    expect(status(await confirmAutopay(member, { autopayId: started.autopayId, gatewayPaymentId: auth.paymentId, signature: "x".repeat(64) }).catch((e) => e))).toBe(403);
    const confirmed = await confirmAutopay(member, { autopayId: started.autopayId, gatewayPaymentId: auth.paymentId, signature: auth.signature });
    expect(confirmed).toMatchObject({ status: "authenticated", chargeCount: 0 });
    // A second autopay is refused while one is on.
    expect(status(await startAutopay(member, plan.id).catch((e) => e))).toBe(409);
    const before = await db.collection("memberships").countDocuments({ gymId: owner.gym.id });

    // Razorpay charges the cycle and sends subscription.charged (twice: retries are harmless).
    const charge = fakeSubscriptionCharge(started.subscriptionId);
    const body = JSON.stringify({
      event: "subscription.charged",
      payload: { subscription: { entity: { id: started.subscriptionId, notes: { gym_id: owner.gym.id } } }, payment: { entity: { id: charge.paymentId } } },
    });
    expect((await handleGatewayWebhook(body, fakeWebhookSignature(body))).ok).toBe(true);
    await applySubscriptionEvent(owner.gym.id, started.subscriptionId, "subscription.charged", charge.paymentId);

    expect(await db.collection("memberships").countDocuments({ gymId: owner.gym.id })).toBe(before + 1);
    const renewed = await db.collection("memberships").findOne({ gymId: owner.gym.id, kind: "renewal" });
    expect(renewed).toMatchObject({ totalPaise: 100000, admissionFeePaise: 0 });
    const paid = await db.collection("payments").find({ gymId: owner.gym.id, method: "online" }).toArray();
    expect(paid).toHaveLength(1);
    expect(paid[0]).toMatchObject({ amountPaise: 100000, gatewayPaymentId: charge.paymentId });
    const order = await db.collection("onlineOrders").findOne({ gymId: owner.gym.id, purpose: "autopay" });
    expect(order).toMatchObject({ amountPaise: 107000, platformFeePaise: 7000, gymSharePaise: 100000, status: "paid" });
    expect(order!.transferId).toMatch(/^trf_/);
    expect(await inGym(member, (tx) => myAutopay(tx, member))).toMatchObject({ status: "active", chargeCount: 1 });
    expect((await inGym(owner, (tx) => gymPayouts(tx, owner))).autopayCount).toBe(1);

    // A failed retry warns the member; turning it off cancels at Razorpay.
    await applySubscriptionEvent(owner.gym.id, started.subscriptionId, "subscription.pending", null);
    expect(await inGym(member, (tx) => myAutopay(tx, member))).toMatchObject({ status: "pending" });
    await stopAutopay(member);
    expect(await inGym(member, (tx) => myAutopay(tx, member))).toBeNull();
  });

  it("autopay with no running membership charges the first cycle at once", async () => {
    const { owner, member, plan, membershipId } = await setup();
    await inGym(owner, (tx) => requestOnlinePayments(tx, owner, null));
    await setGymPayoutAccount(await platformAdmin(), owner.gym.id, { razorpayAccountId: "acc_ABCDEFGHIJ1234", status: "active" });
    const db = await testDb();
    await db.collection("memberships").updateOne({ _id: membershipId } as never, { $set: { state: "cancelled" } });
    const started = await startAutopay(member, plan.id);
    expect(started.startsNow).toBe(true);
    const c = fakeSubscriptionCheckout(started.subscriptionId);
    const after = await confirmAutopay(member, { autopayId: started.autopayId, gatewayPaymentId: c.paymentId, signature: c.signature });
    expect(after).toMatchObject({ status: "active", chargeCount: 1 });
    expect(await db.collection("payments").countDocuments({ gymId: owner.gym.id, method: "online", amountPaise: 100000 })).toBe(1);
  });
});
