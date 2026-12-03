import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { deleteFoodLog } from "@/server/modules/nutrition/service";

export const DELETE = route({ auth: "gym" }, async ({ ctx, params }) => inGym(ctx, (tx) => deleteFoodLog(tx, ctx, params.id!)));
