import { rosterQuery } from "@/shared/schemas/classes";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { classRoster } from "@/server/modules/classes/service";

/** Who booked one session (staff only). */
export const GET = route({ auth: "gym", query: rosterQuery }, async ({ ctx, query, params }) => inGym(ctx, (tx) => classRoster(tx, ctx, params.id!, query.date)));
