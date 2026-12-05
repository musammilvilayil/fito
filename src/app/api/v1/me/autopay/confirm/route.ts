import { z } from "zod";
import { asMember } from "@/server/http/member";
import { route } from "@/server/http/route";
import { confirmAutopay } from "@/server/modules/payments/autopay";

const body = z.object({
  autopayId: z.uuid(),
  gatewayPaymentId: z.string().trim().min(1).max(64),
  signature: z.string().trim().min(1).max(256),
});

/** The member approved the mandate: verify it with the gateway. */
export const POST = route({ auth: "gym", body }, async ({ ctx, body }) => ({ autopay: await confirmAutopay(asMember(ctx), body) }));
