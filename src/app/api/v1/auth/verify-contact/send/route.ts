import { verifyContactSendSchema } from "@/shared/schemas/auth";
import { clientIp, route } from "@/server/http/route";
import { startVerifyContact } from "@/server/modules/auth/verification";

export const POST = route({ auth: "user", body: verifyContactSendSchema }, async ({ req, body, session }) =>
  startVerifyContact(session, body.channel, { ip: clientIp(req), userAgent: req.headers.get("user-agent") }),
);
