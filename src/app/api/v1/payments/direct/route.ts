import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { directView, setPayMethod } from "@/server/modules/payments/direct";
import { directMethodSchema } from "@/shared/schemas/direct-pay";

/** How members pay this gym: own Razorpay, UPI ID, or through FITO. */
export const GET = route({ auth: "gym", permission: "payments.view" }, async ({ ctx }) => inGym(ctx, async (tx) => directView((await tx.gyms.findOne({ _id: ctx.gym.id }))!)));

/** Switch which one members use. */
export const PATCH = route({ auth: "gym", permission: "gym.manage", body: directMethodSchema }, async ({ ctx, body }) => inGym(ctx, (tx) => setPayMethod(tx, ctx, body.method)));
