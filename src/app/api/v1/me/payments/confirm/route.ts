import { z } from "zod";
import { route } from "@/server/http/route";
import { confirmCheckout } from "@/server/modules/payments/online";
import { asMember } from "@/server/http/member";

const body = z.object({
  orderId: z.uuid(),
  gatewayPaymentId: z.string().trim().min(1).max(64),
  signature: z.string().trim().min(1).max(256),
});

/** The browser checkout finished: verify the signature and the payment with the gateway, then record it. */
export const POST = route({ auth: "gym", body }, async ({ ctx, body }) => confirmCheckout(asMember(ctx), body));
