import { z } from "zod";
import { route } from "@/server/http/route";
import { setGymPayoutAccount } from "@/server/modules/payments/online";

const body = z.object({
  razorpayAccountId: z.string().trim().max(40).nullable().optional().transform((v) => v || null),
  status: z.enum(["active", "paused"]),
});

/** Link (or pause) a gym's Razorpay Route account. Platform admins only. */
export const POST = route({ auth: "user", body }, async ({ session, params, body }) => setGymPayoutAccount(session, params.gymId!, body));
