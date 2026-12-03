import { route } from "@/server/http/route";
import { businessDetail } from "@/server/modules/business/service";

export const GET = route({ auth: "user" }, async ({ session, params }) => businessDetail(session, params.id!));
