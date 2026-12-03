import { businessProfileSchema } from "@/shared/schemas/business";
import { route } from "@/server/http/route";
import { updateBusiness } from "@/server/modules/business/service";

export const POST = route({ auth: "user", body: businessProfileSchema }, async ({ session, body }) => updateBusiness(session, body));
