import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { setEquipmentMaintenance } from "@/server/modules/equipment/service";
import { equipmentMaintenanceSchema } from "@/shared/schemas/equipment";

export const POST = route({ auth: "gym", permission: "equipment.manage", body: equipmentMaintenanceSchema }, async ({ ctx, body, params }) =>
  inGym(ctx, (tx) => setEquipmentMaintenance(tx, ctx, params.id!, body)),
);
