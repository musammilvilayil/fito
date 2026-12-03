import { partnerSharesSchema } from "@/shared/schemas/partners";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { updateShares } from "@/server/modules/partners/service";

/** Changes what you share with this partner (applies immediately). */
export const POST = route({ auth: "gym", body: partnerSharesSchema }, async ({ ctx, params, body }) => inGym(ctx, (tx) => updateShares(tx, ctx, params.id!, body.shares)));
