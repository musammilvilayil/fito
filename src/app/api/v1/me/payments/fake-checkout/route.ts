import { z } from "zod";
import { inGym } from "@/server/auth/context";
import { notFound } from "@/server/errors";
import { route } from "@/server/http/route";
import { fakeCheckout, paymentGateway } from "@/server/modules/payments/gateway";
import { asMember } from "@/server/http/member";

const body = z.object({ orderId: z.uuid(), outcome: z.enum(["captured", "failed"]).default("captured") });

/**
 * Test checkout for the fake gateway (automated tests only). Does nothing
 * unless PAYMENTS_PROVIDER=fake.
 */
export const POST = route({ auth: "gym", body }, async ({ ctx, body }) => {
  if (paymentGateway()?.name !== "fake") throw notFound();
  const m = asMember(ctx);
  const order = await inGym(m, (tx) => tx.onlineOrders.findOne({ _id: body.orderId, memberId: m.memberId }));
  if (!order) throw notFound("Order not found.");
  return fakeCheckout(order.gatewayOrderId, order.amountPaise, body.outcome);
});
