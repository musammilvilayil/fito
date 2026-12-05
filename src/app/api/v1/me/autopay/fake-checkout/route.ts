import { z } from "zod";
import { inGym } from "@/server/auth/context";
import { notFound } from "@/server/errors";
import { asMember } from "@/server/http/member";
import { route } from "@/server/http/route";
import { fakeSubscriptionCheckout, paymentGateway } from "@/server/modules/payments/gateway";

/** Test mandate approval for the fake gateway (automated tests only). */
export const POST = route({ auth: "gym", body: z.object({ autopayId: z.uuid() }) }, async ({ ctx, body }) => {
  if (paymentGateway()?.name !== "fake") throw notFound();
  const m = asMember(ctx);
  const a = await inGym(m, (tx) => tx.autopays.findOne({ _id: body.autopayId, memberId: m.memberId }));
  if (!a) throw notFound("Autopay not found.");
  return fakeSubscriptionCheckout(a.gatewaySubscriptionId);
});
