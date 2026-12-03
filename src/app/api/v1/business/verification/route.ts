import { verificationSubmitSchema } from "@/shared/schemas/business";
import { route } from "@/server/http/route";
import { submitForVerification } from "@/server/modules/business/service";

/** Sends the profile and registration details to the FITO team for verification. */
export const POST = route({ auth: "user", body: verificationSubmitSchema }, async ({ session, body }) => submitForVerification(session, body));
