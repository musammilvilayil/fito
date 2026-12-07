import { z } from "zod";
import { inGym } from "@/server/auth/context";
import { asMember } from "@/server/http/member";
import { route } from "@/server/http/route";
import { createUpiClaim } from "@/server/modules/payments/direct";
import { priceItem, upiQuote } from "@/server/modules/payments/online";
import { upiClaimSchema } from "@/shared/schemas/direct-pay";

const item = z.discriminatedUnion("purpose", [
  z.object({ purpose: z.literal("dues"), membershipId: z.uuid() }),
  z.object({ purpose: z.literal("renewal"), planId: z.uuid() }),
]);

/** The UPI ID, fixed amount and pay link for one item. */
export const GET = route({ auth: "gym", query: item }, async ({ ctx, query }) => {
  const m = asMember(ctx);
  return inGym(m, (tx) => upiQuote(tx, m, query));
});

/** The member paid by UPI and sends the 12-digit reference; staff confirm it. */
export const POST = route({ auth: "gym", body: upiClaimSchema }, async ({ ctx, body }) => {
  const m = asMember(ctx);
  return inGym(m, async (tx) => createUpiClaim(tx, m, body, await priceItem(tx, m, body)));
});
