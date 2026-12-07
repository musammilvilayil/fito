import { gymClassUpdateSchema } from "@/shared/schemas/classes";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { removeClass, updateClass } from "@/server/modules/classes/service";

export const PATCH = route({ auth: "gym", permission: "classes.manage", body: gymClassUpdateSchema }, async ({ ctx, body, params }) =>
  inGym(ctx, (tx) => updateClass(tx, ctx, params.id!, body)),
);

/** Removes the class from the timetable; future bookings are cancelled. */
export const DELETE = route({ auth: "gym", permission: "classes.manage" }, async ({ ctx, params }) => inGym(ctx, (tx) => removeClass(tx, ctx, params.id!)));
