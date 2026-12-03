import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { setEquipmentStatus } from "@/server/modules/equipment/service";
import { equipmentStatusSchema } from "@/shared/schemas/equipment";

/** Out of service (with a reason) or back in use. */
export const POST = route({ auth: "gym", permission: "equipment.manage", body: equipmentStatusSchema }, async ({ ctx, body, params }) =>
  inGym(ctx, (tx) => setEquipmentStatus(tx, ctx, params.id!, body)),
);
