import { route } from "@/server/http/route";
import { platformBusinessDetail } from "@/server/modules/business/service";

export const GET = route({ auth: "user" }, async ({ session, params }) => platformBusinessDetail(session, params.id!));
