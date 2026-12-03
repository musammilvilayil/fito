import { enquiryStatusSchema } from "@/shared/schemas/business";
import { route } from "@/server/http/route";
import { partnerSetEnquiryStatus } from "@/server/modules/business/service";

export const POST = route({ auth: "user", body: enquiryStatusSchema }, async ({ session, body, params }) => partnerSetEnquiryStatus(session, params.id!, body.status));
