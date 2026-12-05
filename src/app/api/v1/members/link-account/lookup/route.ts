import { z } from "zod";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { lookupAccountCode } from "@/server/modules/members/account-link";

const body = z.object({ code: z.string().trim().min(1).max(200) });

/** Who a scanned FITO QR belongs to, and register entries that may be them. */
export const POST = route({ auth: "gym", body }, async ({ ctx, body }) => inGym(ctx, (tx) => lookupAccountCode(tx, ctx, body.code)));
