import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { updateFaultReport } from "@/server/modules/equipment/service";
import { equipmentReportUpdateSchema } from "@/shared/schemas/equipment";

export const PATCH = route({ auth: "gym", permission: "equipment.manage", body: equipmentReportUpdateSchema }, async ({ ctx, body, params }) =>
  inGym(ctx, (tx) => updateFaultReport(tx, ctx, params.id!, body)),
);
