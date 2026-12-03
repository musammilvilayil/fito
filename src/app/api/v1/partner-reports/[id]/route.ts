import { partnerReportReviewSchema } from "@/shared/schemas/partners";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { reviewPartnerReport } from "@/server/modules/partners/service";

export const POST = route({ auth: "gym", permission: "members.manage", body: partnerReportReviewSchema }, async ({ ctx, params, body }) =>
  inGym(ctx, (tx) => reviewPartnerReport(tx, ctx, params.id!, body.status)),
);
