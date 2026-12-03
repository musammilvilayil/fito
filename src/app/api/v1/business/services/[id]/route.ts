import { businessServiceSchema } from "@/shared/schemas/business";
import { route } from "@/server/http/route";
import { saveService } from "@/server/modules/business/service";

export const POST = route({ auth: "user", body: businessServiceSchema }, async ({ session, body, params }) => saveService(session, body, params.id!));
