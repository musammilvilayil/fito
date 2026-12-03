import { verificationDecisionSchema } from "@/shared/schemas/business";
import { route } from "@/server/http/route";
import { decideBusiness } from "@/server/modules/business/service";

/** Verify, reject (with a note), suspend or reinstate a business partner. */
export const POST = route({ auth: "user", body: verificationDecisionSchema }, async ({ session, body, params }) => decideBusiness(session, params.id!, body));
