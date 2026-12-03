import { enquiryReplySchema } from "@/shared/schemas/business";
import { route } from "@/server/http/route";
import { memberReply } from "@/server/modules/business/service";

export const POST = route({ auth: "user", body: enquiryReplySchema }, async ({ session, body, params }) => memberReply(session, params.id!, body.text));
