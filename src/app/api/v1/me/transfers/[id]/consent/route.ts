import { transferConsentSchema } from "@/shared/schemas/transfer";
import { route } from "@/server/http/route";
import { consentAndComplete } from "@/server/modules/transfers/service";

/** The member chooses what moves with them and confirms; the transfer completes in one step. */
export const POST = route({ auth: "user", body: transferConsentSchema }, async ({ session, params, body }) => consentAndComplete(session, params.id!, body));
