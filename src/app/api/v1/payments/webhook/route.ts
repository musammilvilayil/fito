import { NextResponse } from "next/server";
import { route } from "@/server/http/route";
import { handleGatewayWebhook } from "@/server/modules/payments/online";

/**
 * Razorpay webhook (Dashboard → Webhooks, events order.paid, payment.captured
 * and payment.failed, secret = RAZORPAY_WEBHOOK_SECRET). The signature over
 * the raw body is checked before anything is read.
 */
export const POST = route({ auth: "public" }, async ({ req }) => {
  const raw = await req.text();
  const result = await handleGatewayWebhook(raw, req.headers.get("x-razorpay-signature"));
  if (!result.ok) return NextResponse.json({ error: { code: "bad_signature", message: "Invalid signature" } }, { status: 401 });
  return { received: true };
});
