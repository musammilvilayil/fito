import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { inGym, type GymContext } from "@/server/auth/context";
import { resolveSession } from "@/server/auth/session";
import { resetEnvCache } from "@/server/env";
import { AppError } from "@/server/errors";
import { acceptInvite } from "@/server/modules/auth/service";
import { createMember } from "@/server/modules/members/service";
import { sellMembership } from "@/server/modules/memberships/service";
import { fakeCheckout, fakeWebhookSignature } from "@/server/modules/payments/gateway";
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
import { settlementDateFor, splitOnlinePayment } from "@/shared/settlement";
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

  it("splits 5% to FITO and settles on the 5th of the next month", () => {
    expect(splitOnlinePayment(120000, 5)).toEqual({ platformFeePaise: 6000, gymSharePaise: 114000 });
    expect(splitOnlinePayment(999, 5)).toEqual({ platformFeePaise: 49, gymSharePaise: 950 });
    expect(settlementDateFor("2026-12-05", 5)).toBe("2027-01-05");
    expect(settlementDateFor("2027-01-31", 5)).toBe("2027-02-05");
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
    expect(order).toMatchObject({ provider: "fake", amountPaise: 120000 });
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
    expect(p.settlements).toEqual([expect.objectContaining({ count: 1, grossPaise: 120000, feePaise: 6000, sharePaise: 114000, status: "scheduled" })]);
    expect(p.recent[0]).toMatchObject({ memberName: "Asha Nair", sharePaise: 114000 });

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
});
