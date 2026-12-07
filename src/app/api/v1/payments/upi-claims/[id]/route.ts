import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { decideUpiClaim } from "@/server/modules/payments/direct";
import { upiDecisionSchema } from "@/shared/schemas/direct-pay";

/** Confirm (records the payment) or reject a member's UPI payment. */
export const POST = route({ auth: "gym", permission: "payments.record", body: upiDecisionSchema }, async ({ ctx, params, body }) =>
  inGym(ctx, (tx) => decideUpiClaim(tx, ctx, params.id!, body)),
);
