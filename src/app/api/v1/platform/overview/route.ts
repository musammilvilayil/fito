import { route } from "@/server/http/route";
import { platformOverview } from "@/server/modules/business/service";

export const GET = route({ auth: "user" }, async ({ session }) => platformOverview(session));
