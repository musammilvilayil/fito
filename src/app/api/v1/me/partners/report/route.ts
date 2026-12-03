import { partnerReportSchema } from "@/shared/schemas/partners";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { reportMember } from "@/server/modules/partners/service";

/** Reports a member to the gym's managers (and blocks them by default). */
export const POST = route({ auth: "gym", body: partnerReportSchema }, async ({ ctx, body }) => inGym(ctx, (tx) => reportMember(tx, ctx, body)));
