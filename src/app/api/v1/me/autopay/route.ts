import { z } from "zod";
import { inGym } from "@/server/auth/context";
import { asMember } from "@/server/http/member";
import { route } from "@/server/http/route";
import { myAutopay, startAutopay, stopAutopay } from "@/server/modules/payments/autopay";

/** The member's autopay, if one is on. */
export const GET = route({ auth: "gym" }, async ({ ctx }) => {
  const m = asMember(ctx);
  return { autopay: await inGym(m, (tx) => myAutopay(tx, m)) };
});

/** Starts autopay for a plan: a Razorpay subscription the member approves in the checkout. */
export const POST = route({ auth: "gym", body: z.object({ planId: z.uuid() }) }, async ({ ctx, body }) => startAutopay(asMember(ctx), body.planId));

/** Turns autopay off (cancels the subscription at Razorpay). */
export const DELETE = route({ auth: "gym" }, async ({ ctx }) => stopAutopay(asMember(ctx)));
