import { otpSendSchema } from "@/shared/schemas/auth";
import { clientIp, route } from "@/server/http/route";
import { startSignupOtp } from "@/server/modules/auth/verification";

/** Sign-up step 1: sends a 6-digit code to an email or mobile number not yet on FITO. */
export const POST = route({ auth: "public", body: otpSendSchema }, async ({ req, body }) =>
  startSignupOtp({ channel: body.channel, destination: body.destination! }, { ip: clientIp(req), userAgent: req.headers.get("user-agent") }),
);
