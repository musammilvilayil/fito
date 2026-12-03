import { partnerResponseSchema } from "@/shared/schemas/partners";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { respondToInvite } from "@/server/modules/partners/service";

/** Accepts (choosing what you share back) or declines an invite. */
export const POST = route({ auth: "gym", body: partnerResponseSchema }, async ({ ctx, params, body }) => inGym(ctx, (tx) => respondToInvite(tx, ctx, params.id!, body)));
