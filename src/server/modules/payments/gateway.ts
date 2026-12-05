import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "../../env";
import { logger } from "../../logger";

/**
 * Online payment gateway boundary.
 *
 * FITO uses Razorpay Route (marketplace): FITO's Razorpay account collects a
 * member's payment, and the gym's share is transferred to the gym's linked
 * account at order time, held until the monthly settlement day. Razorpay
 * releases it on that day; FITO never holds gym money itself.
 *
 * `fake` is a scripted stand-in for automated tests (no network): it signs
 * with a fixed test secret so the same verification code runs.
 */
export type GatewayOrder = { id: string; amountPaise: number };
export type GatewayPayment = {
  id: string;
  orderId: string | null;
  status: "captured" | "authorized" | "failed" | "other";
  amountPaise: number;
  method: string | null;
  /** Razorpay's fee including GST, once captured. */
  feePaise: number | null;
};
export type SubscriptionStatus = "created" | "authenticated" | "active" | "pending" | "halted" | "cancelled" | "completed";

export interface PaymentGateway {
  readonly name: "razorpay" | "fake";
  /** Public key for the browser checkout (Razorpay key id). */
  readonly publicKey: string;
  createOrder(input: {
    amountPaise: number;
    receipt: string;
    notes: Record<string, string>;
    transfer: { account: string; amountPaise: number; onHoldUntil: Date };
  }): Promise<GatewayOrder>;
  /** Signature the checkout returns: HMAC-SHA256(order_id|payment_id, key secret). */
  verifyCheckout(input: { orderId: string; paymentId: string; signature: string }): boolean;
  fetchPayment(paymentId: string): Promise<GatewayPayment>;
  /** Transfer ids created from a payment (Route). */
  fetchTransfers(paymentId: string): Promise<{ id: string; amountPaise: number; onHoldUntil: number | null }[]>;
  verifyWebhook(rawBody: string, signature: string | null): boolean;
  /** Linked account status, or null when Razorpay doesn't know it. */
  fetchLinkedAccount(accountId: string): Promise<{ id: string; status: string; name: string | null } | null>;

  /* Autopay (Razorpay Subscriptions). Route transfers are made per charge. */
  createPlan(input: { period: "daily" | "weekly" | "monthly"; interval: number; amountPaise: number; name: string; notes: Record<string, string> }): Promise<{ id: string }>;
  createSubscription(input: { planId: string; totalCount: number; startAt: Date | null; notes: Record<string, string> }): Promise<{ id: string; status: SubscriptionStatus }>;
  fetchSubscription(subscriptionId: string): Promise<{ id: string; status: SubscriptionStatus }>;
  cancelSubscription(subscriptionId: string): Promise<{ id: string; status: SubscriptionStatus }>;
  /** Signature the subscription checkout returns: HMAC-SHA256(payment_id|subscription_id, key secret). */
  verifySubscriptionCheckout(input: { subscriptionId: string; paymentId: string; signature: string }): boolean;
  /** Route transfer from a captured payment to a linked account, held until the settlement day. */
  transferPayment(paymentId: string, transfer: { account: string; amountPaise: number; onHoldUntil: Date; notes: Record<string, string> }): Promise<{ id: string }>;
}

function hmac(secret: string, data: string) {
  return createHmac("sha256", secret).update(data).digest("hex");
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export class GatewayError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

class Razorpay implements PaymentGateway {
  readonly name = "razorpay" as const;
  constructor(
    readonly publicKey: string,
    private readonly secret: string,
    private readonly webhookSecret: string | undefined,
  ) {}

  private async call<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
    const res = await fetch(`https://api.razorpay.com${path}`, {
      method: init?.method ?? "GET",
      headers: {
        authorization: `Basic ${Buffer.from(`${this.publicKey}:${this.secret}`).toString("base64")}`,
        "content-type": "application/json",
      },
      body: init?.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    if (!res.ok) {
      let description = text.slice(0, 200);
      try {
        description = (JSON.parse(text) as { error?: { description?: string } }).error?.description ?? description;
      } catch {
        /* not JSON */
      }
      logger.warn("razorpay_error", { path: path.replace(/[A-Za-z0-9_]{14,}/g, ":id"), status: res.status, description });
      throw new GatewayError(description, res.status);
    }
    return JSON.parse(text) as T;
  }

  async createOrder(input: Parameters<PaymentGateway["createOrder"]>[0]) {
    const o = await this.call<{ id: string; amount: number }>("/v1/orders", {
      method: "POST",
      body: {
        amount: input.amountPaise,
        currency: "INR",
        receipt: input.receipt.slice(0, 40),
        notes: input.notes,
        transfers: [
          {
            account: input.transfer.account,
            amount: input.transfer.amountPaise,
            currency: "INR",
            notes: input.notes,
            on_hold: true,
            on_hold_until: Math.floor(input.transfer.onHoldUntil.getTime() / 1000),
          },
        ],
      },
    });
    return { id: o.id, amountPaise: o.amount };
  }

  verifyCheckout({ orderId, paymentId, signature }: { orderId: string; paymentId: string; signature: string }) {
    return safeEqual(hmac(this.secret, `${orderId}|${paymentId}`), signature);
  }

  async fetchPayment(paymentId: string): Promise<GatewayPayment> {
    const p = await this.call<{ id: string; order_id: string | null; status: string; amount: number; method: string | null; fee?: number | null }>(
      `/v1/payments/${encodeURIComponent(paymentId)}`,
    );
    const status = p.status === "captured" || p.status === "authorized" || p.status === "failed" ? p.status : "other";
    return { id: p.id, orderId: p.order_id, status, amountPaise: p.amount, method: p.method, feePaise: p.fee ?? null };
  }

  async createPlan(input: Parameters<PaymentGateway["createPlan"]>[0]) {
    const r = await this.call<{ id: string }>("/v1/plans", {
      method: "POST",
      body: { period: input.period, interval: input.interval, item: { name: input.name.slice(0, 100), amount: input.amountPaise, currency: "INR" }, notes: input.notes },
    });
    return { id: r.id };
  }

  async createSubscription(input: Parameters<PaymentGateway["createSubscription"]>[0]) {
    const r = await this.call<{ id: string; status: SubscriptionStatus }>("/v1/subscriptions", {
      method: "POST",
      body: {
        plan_id: input.planId,
        total_count: input.totalCount,
        customer_notify: 1,
        notes: input.notes,
        ...(input.startAt ? { start_at: Math.floor(input.startAt.getTime() / 1000) } : {}),
      },
    });
    return { id: r.id, status: r.status };
  }

  async fetchSubscription(subscriptionId: string) {
    const r = await this.call<{ id: string; status: SubscriptionStatus }>(`/v1/subscriptions/${encodeURIComponent(subscriptionId)}`);
    return { id: r.id, status: r.status };
  }

  async cancelSubscription(subscriptionId: string) {
    const r = await this.call<{ id: string; status: SubscriptionStatus }>(`/v1/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`, {
      method: "POST",
      body: { cancel_at_cycle_end: 0 },
    });
    return { id: r.id, status: r.status };
  }

  verifySubscriptionCheckout({ subscriptionId, paymentId, signature }: { subscriptionId: string; paymentId: string; signature: string }) {
    return safeEqual(hmac(this.secret, `${paymentId}|${subscriptionId}`), signature);
  }

  async transferPayment(paymentId: string, t: Parameters<PaymentGateway["transferPayment"]>[1]) {
    const r = await this.call<{ items?: { id: string }[]; id?: string }>(`/v1/payments/${encodeURIComponent(paymentId)}/transfers`, {
      method: "POST",
      body: {
        transfers: [
          { account: t.account, amount: t.amountPaise, currency: "INR", notes: t.notes, on_hold: true, on_hold_until: Math.floor(t.onHoldUntil.getTime() / 1000) },
        ],
      },
    });
    return { id: r.items?.[0]?.id ?? r.id ?? "" };
  }

  async fetchTransfers(paymentId: string) {
    const r = await this.call<{ items: { id: string; amount: number; on_hold_until: number | null }[] }>(`/v1/payments/${encodeURIComponent(paymentId)}/transfers`);
    return r.items.map((t) => ({ id: t.id, amountPaise: t.amount, onHoldUntil: t.on_hold_until }));
  }

  verifyWebhook(rawBody: string, signature: string | null) {
    if (!this.webhookSecret || !signature) return false;
    return safeEqual(hmac(this.webhookSecret, rawBody), signature);
  }

  async fetchLinkedAccount(accountId: string) {
    try {
      const a = await this.call<{ id: string; status: string; legal_business_name?: string; business_name?: string }>(`/v2/accounts/${encodeURIComponent(accountId)}`);
      return { id: a.id, status: a.status, name: a.legal_business_name ?? a.business_name ?? null };
    } catch (err) {
      if (err instanceof GatewayError && (err.status === 400 || err.status === 404)) return null;
      throw err;
    }
  }
}

/** Test stand-in. Orders and payments live in memory; signatures use a fixed test secret. */
export const FAKE_SECRET = "fito-fake-gateway-secret";
const fakePayments = new Map<string, GatewayPayment>();
const fakePlans = new Map<string, number>();
const fakeSubs = new Map<string, { planId: string; status: SubscriptionStatus; startAt: Date | null }>();

class FakeGateway implements PaymentGateway {
  readonly name = "fake" as const;
  readonly publicKey = "rzp_test_fake";

  async createOrder(input: Parameters<PaymentGateway["createOrder"]>[0]) {
    return { id: `order_fake${randomBytes(7).toString("hex")}`, amountPaise: input.amountPaise };
  }

  verifyCheckout({ orderId, paymentId, signature }: { orderId: string; paymentId: string; signature: string }) {
    return safeEqual(hmac(FAKE_SECRET, `${orderId}|${paymentId}`), signature);
  }

  async fetchPayment(paymentId: string) {
    const p = fakePayments.get(paymentId);
    if (!p) throw new GatewayError("The id provided does not exist", 400);
    return p;
  }

  async fetchTransfers(paymentId: string) {
    return [{ id: `trf_fake${paymentId.slice(-10)}`, amountPaise: 0, onHoldUntil: null }];
  }

  verifyWebhook(rawBody: string, signature: string | null) {
    return Boolean(signature) && safeEqual(hmac(FAKE_SECRET, rawBody), signature!);
  }

  async fetchLinkedAccount(accountId: string) {
    return accountId.startsWith("acc_") ? { id: accountId, status: "activated", name: "Test linked account" } : null;
  }

  async createPlan(input: Parameters<PaymentGateway["createPlan"]>[0]) {
    const id = `plan_fake${randomBytes(7).toString("hex")}`;
    fakePlans.set(id, input.amountPaise);
    return { id };
  }

  async createSubscription(input: Parameters<PaymentGateway["createSubscription"]>[0]) {
    const id = `sub_fake${randomBytes(7).toString("hex")}`;
    fakeSubs.set(id, { planId: input.planId, status: "created", startAt: input.startAt });
    return { id, status: "created" as const };
  }

  async fetchSubscription(subscriptionId: string) {
    const s = fakeSubs.get(subscriptionId);
    if (!s) throw new GatewayError("The id provided does not exist", 400);
    return { id: subscriptionId, status: s.status };
  }

  async cancelSubscription(subscriptionId: string) {
    const s = fakeSubs.get(subscriptionId);
    if (!s) throw new GatewayError("The id provided does not exist", 400);
    s.status = "cancelled";
    return { id: subscriptionId, status: s.status };
  }

  verifySubscriptionCheckout({ subscriptionId, paymentId, signature }: { subscriptionId: string; paymentId: string; signature: string }) {
    return safeEqual(hmac(FAKE_SECRET, `${paymentId}|${subscriptionId}`), signature);
  }

  async transferPayment(paymentId: string) {
    if (!fakePayments.has(paymentId)) throw new GatewayError("The payment does not exist", 400);
    return { id: `trf_fake${randomBytes(7).toString("hex")}` };
  }
}

/**
 * Test helper: the member approves the autopay mandate. With no start date
 * the first cycle is charged at once (like Razorpay); otherwise only a small
 * authorisation payment is made.
 */
export function fakeSubscriptionCheckout(subscriptionId: string) {
  const sub = fakeSubs.get(subscriptionId);
  if (!sub) throw new GatewayError("The id provided does not exist", 400);
  const immediate = !sub.startAt || sub.startAt.getTime() <= Date.now();
  sub.status = immediate ? "active" : "authenticated";
  const paymentId = `pay_fake${randomBytes(7).toString("hex")}`;
  fakePayments.set(paymentId, { id: paymentId, orderId: `order_fake${randomBytes(7).toString("hex")}`, status: "captured", amountPaise: immediate ? fakePlans.get(sub.planId)! : 500, method: "upi", feePaise: null });
  return { subscriptionId, paymentId, signature: hmac(FAKE_SECRET, `${paymentId}|${subscriptionId}`) };
}

/** Test helper: Razorpay charges the next autopay cycle. Returns the payment id the webhook would carry. */
export function fakeSubscriptionCharge(subscriptionId: string, outcome: "captured" | "failed" = "captured") {
  const sub = fakeSubs.get(subscriptionId);
  if (!sub) throw new GatewayError("The id provided does not exist", 400);
  sub.status = outcome === "captured" ? "active" : "pending";
  const paymentId = `pay_fake${randomBytes(7).toString("hex")}`;
  const amountPaise = fakePlans.get(sub.planId)!;
  fakePayments.set(paymentId, { id: paymentId, orderId: `order_fake${randomBytes(7).toString("hex")}`, status: outcome, amountPaise, method: "upi", feePaise: Math.round(amountPaise * 0.0236) });
  return { paymentId, amountPaise };
}

/** Test helper: "pays" a fake order and returns what the checkout would. */
export function fakeCheckout(orderId: string, amountPaise: number, outcome: "captured" | "failed" = "captured") {
  const paymentId = `pay_fake${randomBytes(7).toString("hex")}`;
  fakePayments.set(paymentId, { id: paymentId, orderId, status: outcome, amountPaise, method: "upi", feePaise: outcome === "captured" ? Math.round(amountPaise * 0.0236) : null });
  return { orderId, paymentId, signature: hmac(FAKE_SECRET, `${orderId}|${paymentId}`) };
}

/** Signs a webhook body the way the fake gateway expects (tests only). */
export function fakeWebhookSignature(rawBody: string) {
  return hmac(FAKE_SECRET, rawBody);
}

let fake: FakeGateway | undefined;

/** The configured gateway, or null when online payments are off. */
export function paymentGateway(): PaymentGateway | null {
  const e = env();
  const provider = e.PAYMENTS_PROVIDER ?? (e.RAZORPAY_KEY_ID && e.RAZORPAY_KEY_SECRET ? "razorpay" : "off");
  if (provider === "fake") return (fake ??= new FakeGateway());
  if (provider === "razorpay" && e.RAZORPAY_KEY_ID && e.RAZORPAY_KEY_SECRET) return new Razorpay(e.RAZORPAY_KEY_ID, e.RAZORPAY_KEY_SECRET, e.RAZORPAY_WEBHOOK_SECRET);
  return null;
}
