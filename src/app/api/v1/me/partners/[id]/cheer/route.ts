import { partnerCheerSchema } from "@/shared/schemas/partners";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { sendCheer } from "@/server/modules/partners/service";

export const POST = route({ auth: "gym", body: partnerCheerSchema }, async ({ ctx, params, body }) => inGym(ctx, (tx) => sendCheer(tx, ctx, params.id!, body)));
