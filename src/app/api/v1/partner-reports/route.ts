import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { listPartnerReports } from "@/server/modules/partners/service";

/** Member-to-member reports for managers to review. */
export const GET = route({ auth: "gym", permission: "members.manage" }, async ({ ctx }) => inGym(ctx, async (tx) => ({ reports: await listPartnerReports(tx, ctx) })));
