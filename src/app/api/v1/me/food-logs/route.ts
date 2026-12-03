import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { logFood } from "@/server/modules/nutrition/service";
import { foodLogSchema } from "@/shared/schemas/nutrition";

export const POST = route({ auth: "gym", body: foodLogSchema }, async ({ ctx, body }) => inGym(ctx, (tx) => logFood(tx, ctx, body)));
