import { enquiryReplySchema } from "@/shared/schemas/business";
import { route } from "@/server/http/route";
import { partnerReply } from "@/server/modules/business/service";

export const POST = route({ auth: "user", body: enquiryReplySchema }, async ({ session, body, params }) => partnerReply(session, params.id!, body.text));
