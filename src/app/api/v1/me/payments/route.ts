import { z } from "zod";
import { inGym } from "@/server/auth/context";
import { asMember } from "@/server/http/member";
import { route } from "@/server/http/route";
import { createOnlineOrder, memberPayOptions } from "@/server/modules/payments/online";

/** What the member can pay online (dues and renewals). */
export const GET = route({ auth: "gym" }, async ({ ctx }) => {
  const m = asMember(ctx);
  return inGym(m, (tx) => memberPayOptions(tx, m));
});

const body = z.discriminatedUnion("purpose", [
  z.object({ purpose: z.literal("dues"), membershipId: z.uuid() }),
  z.object({ purpose: z.literal("renewal"), planId: z.uuid() }),
]);

/** Starts an online payment: a Razorpay order with the gym's share held until settlement. */
export const POST = route({ auth: "gym", body }, async ({ ctx, body }) => createOnlineOrder(asMember(ctx), body));
