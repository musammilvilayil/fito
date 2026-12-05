import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { recordOpeningPayment } from "@/server/modules/memberships/opening";
import { openingPaymentSchema } from "@/shared/schemas/billing";

/** First time only: the member already paid by hand on this date. */
export const POST = route({ auth: "gym", permission: "payments.record", body: openingPaymentSchema }, async ({ ctx, body, params }) =>
  inGym(ctx, (tx) => recordOpeningPayment(tx, ctx, params.id!, body)),
);
