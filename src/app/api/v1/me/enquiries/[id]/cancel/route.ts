import { route } from "@/server/http/route";
import { cancelEnquiry } from "@/server/modules/business/service";

export const POST = route({ auth: "user" }, async ({ session, params }) => cancelEnquiry(session, params.id!));
