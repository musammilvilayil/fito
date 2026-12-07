import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { listUpiClaims } from "@/server/modules/payments/direct";

/** UPI payments members said they made, newest waiting ones first. */
export const GET = route({ auth: "gym", permission: "payments.view" }, async ({ ctx }) => inGym(ctx, (tx) => listUpiClaims(tx, ctx)));
