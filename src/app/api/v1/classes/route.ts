import { gymClassSchema } from "@/shared/schemas/classes";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { createClasses, listTimetable, upcomingSessions } from "@/server/modules/classes/service";

/** The weekly timetable and the next 7 days of sessions (with the member's own bookings). */
export const GET = route({ auth: "gym" }, async ({ ctx }) =>
  inGym(ctx, async (tx) => ({ timetable: await listTimetable(tx), ...(await upcomingSessions(tx, ctx)) })),
);

/** Adds a class on one or more weekdays. */
export const POST = route({ auth: "gym", permission: "classes.manage", body: gymClassSchema }, async ({ ctx, body }) => inGym(ctx, (tx) => createClasses(tx, ctx, body)));
