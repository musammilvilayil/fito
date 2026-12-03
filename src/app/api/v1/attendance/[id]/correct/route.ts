import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { correctAttendance } from "@/server/modules/attendance/service";
import { attendanceCorrectionSchema } from "@/shared/schemas/attendance";

/** Fix a visit's check-in or check-out time. The reason is stored on the visit and in the audit log. */
export const POST = route({ auth: "gym", permission: "attendance.override", body: attendanceCorrectionSchema }, async ({ ctx, body, params }) =>
  inGym(ctx, async (tx) => {
    await correctAttendance(tx, ctx, params.id!, body);
    return { ok: true };
  }),
);
