import { classBookingSchema } from "@/shared/schemas/classes";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { bookClass } from "@/server/modules/classes/service";

/** A member books a place in a class session. */
export const POST = route({ auth: "gym", body: classBookingSchema }, async ({ ctx, body }) => inGym(ctx, (tx) => bookClass(tx, ctx, body.classId, body.date)));
