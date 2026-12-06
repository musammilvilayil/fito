import { otpVerifySchema } from "@/shared/schemas/auth";
import { route } from "@/server/http/route";
import { confirmSignupOtp } from "@/server/modules/auth/verification";

/** Sign-up step 2: checks the code and returns a proof for POST /auth/signup or /auth/register (emailProof / phoneProof). */
export const POST = route({ auth: "public", body: otpVerifySchema }, async ({ body }) => confirmSignupOtp(body));
