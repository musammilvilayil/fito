import { forgotStartSchema } from "@/shared/schemas/auth";
import { clientIp, route } from "@/server/http/route";
import { startPasswordReset } from "@/server/modules/auth/verification";

/** Forgot password: sends a code to the email or mobile number typed (same answer whether or not an account exists). */
export const POST = route({ auth: "public", body: forgotStartSchema }, async ({ req, body }) =>
  startPasswordReset(body.identifier, { ip: clientIp(req), userAgent: req.headers.get("user-agent") }),
);
