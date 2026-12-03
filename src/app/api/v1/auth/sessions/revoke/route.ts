import { revokeSessionsSchema } from "@/shared/schemas/auth";
import { revokeSessions } from "@/server/auth/session";
import { badRequest } from "@/server/errors";
import { route } from "@/server/http/route";

/** Signs this account out of one other device, or all other devices. */
export const POST = route({ auth: "user", body: revokeSessionsSchema }, async ({ session, body }) => {
  if ("sessionId" in body && body.sessionId === session.sessionId) throw badRequest("Use Sign out to end this session.");
  const removed = await revokeSessions(session, "others" in body ? "others" : { sessionId: body.sessionId });
  return { removed };
});
