import { verifyContactConfirmSchema } from "@/shared/schemas/auth";
import { route } from "@/server/http/route";
import { confirmVerifyContact } from "@/server/modules/auth/verification";

export const POST = route({ auth: "user", body: verifyContactConfirmSchema }, async ({ body, session }) => confirmVerifyContact(session, body));
