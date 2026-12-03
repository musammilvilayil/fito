import { z } from "zod";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { listFaultReports, reportFault } from "@/server/modules/equipment/service";
import { equipmentReportSchema } from "@/shared/schemas/equipment";

const query = z.object({ open: z.enum(["1", "0"]).optional() });

/** Staff who manage equipment see every report; everyone else sees their own. */
export const GET = route({ auth: "gym", query }, async ({ ctx, query }) => inGym(ctx, async (tx) => ({ reports: await listFaultReports(tx, ctx, { open: query.open === "1" }) })));

/** Anyone in the gym can report a fault. */
export const POST = route({ auth: "gym", body: equipmentReportSchema }, async ({ ctx, body }) => inGym(ctx, (tx) => reportFault(tx, ctx, body)));
