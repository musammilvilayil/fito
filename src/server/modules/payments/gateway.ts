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
export type GatewayPayment = { id: string; orderId: string | null; status: "captured" | "authorized" | "failed" | "other"; amountPaise: number; method: string | null };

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
    const p = await this.call<{ id: string; order_id: string | null; status: string; amount: number; method: string | null }>(`/v1/payments/${encodeURIComponent(paymentId)}`);
    const status = p.status === "captured" || p.status === "authorized" || p.status === "failed" ? p.status : "other";
    return { id: p.id, orderId: p.order_id, status, amountPaise: p.amount, method: p.method };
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
}

/** Test helper: "pays" a fake order and returns what the checkout would. */
export function fakeCheckout(orderId: string, amountPaise: number, outcome: "captured" | "failed" = "captured") {
  const paymentId = `pay_fake${randomBytes(7).toString("hex")}`;
  fakePayments.set(paymentId, { id: paymentId, orderId, status: outcome, amountPaise, method: "upi" });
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
