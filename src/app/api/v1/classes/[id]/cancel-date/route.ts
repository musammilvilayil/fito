import { classCancelDateSchema } from "@/shared/schemas/classes";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { cancelClassDate } from "@/server/modules/classes/service";

/** Skips one date of a weekly class; booked members are told. */
export const POST = route({ auth: "gym", permission: "classes.manage", body: classCancelDateSchema }, async ({ ctx, body, params }) =>
  inGym(ctx, (tx) => cancelClassDate(tx, ctx, params.id!, body.date, body.reason)),
);
