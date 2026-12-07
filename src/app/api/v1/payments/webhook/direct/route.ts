import { NextResponse } from "next/server";
import { route } from "@/server/http/route";
import { logger } from "@/server/logger";
import { razorpayRevoked, verifyDirectWebhook } from "@/server/modules/payments/direct";
import { completeOnlineOrder } from "@/server/modules/payments/online";

/**
 * Webhook on FITO's Razorpay OAuth app (Partner dashboard → Applications →
 * Webhooks; secret = RAZORPAY_OAUTH_WEBHOOK_SECRET). Events from gyms that
 * connected their own Razorpay: payment.captured, order.paid,
 * payment.failed and account.app.authorization_revoked.
 */
export const POST = route({ auth: "public" }, async ({ req }) => {
  const raw = await req.text();
  if (!verifyDirectWebhook(raw, req.headers.get("x-razorpay-signature"))) {
    return NextResponse.json({ error: { code: "bad_signature", message: "Invalid signature" } }, { status: 401 });
  }
  type Entity = { id: string; order_id?: string | null; notes?: Record<string, string> | unknown[] };
  const body = JSON.parse(raw) as { event?: string; account_id?: string; payload?: { payment?: { entity?: Entity }; order?: { entity?: Entity } } };
  if (body.event === "account.app.authorization_revoked" && body.account_id) {
    await razorpayRevoked(body.account_id);
    return { received: true };
  }
  if (!["order.paid", "payment.captured", "payment.failed"].includes(body.event ?? "")) return { received: true };
  const pay = body.payload?.payment?.entity;
  const ord = body.payload?.order?.entity;
  const notes = (o?: Entity) => (o?.notes && !Array.isArray(o.notes) ? (o.notes as Record<string, string>) : {});
  const gymId = notes(ord).gym_id ?? notes(pay).gym_id;
  const orderId = ord?.id ?? pay?.order_id ?? null;
  if (pay?.id && orderId && gymId) {
    try {
      await completeOnlineOrder(gymId, orderId, pay.id);
    } catch (err) {
      logger.warn("direct_webhook_not_applied", { event: body.event, error: (err as Error).message });
    }
  }
  return { received: true };
});
