import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { cancelBooking } from "@/server/modules/classes/service";

/** A member cancels their own booking before the class starts. */
export const DELETE = route({ auth: "gym" }, async ({ ctx, params }) => inGym(ctx, (tx) => cancelBooking(tx, ctx, params.id!)));
