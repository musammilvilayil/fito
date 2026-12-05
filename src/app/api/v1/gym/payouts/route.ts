import { z } from "zod";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { gymPayouts, requestOnlinePayments } from "@/server/modules/payments/online";

export const GET = route({ auth: "gym" }, async ({ ctx }) => inGym(ctx, (tx) => gymPayouts(tx, ctx)));

const body = z.object({ contactNote: z.string().trim().max(300).nullable().optional().transform((v) => v || null) });

/** The owner asks FITO to switch on online payments. */
export const POST = route({ auth: "gym", body }, async ({ ctx, body }) => inGym(ctx, (tx) => requestOnlinePayments(tx, ctx, body.contactNote)));
