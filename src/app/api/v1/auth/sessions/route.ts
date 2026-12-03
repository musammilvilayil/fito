import { listSessions } from "@/server/auth/session";
import { route } from "@/server/http/route";

/** Devices where this account is signed in. */
export const GET = route({ auth: "user" }, async ({ session }) => ({ sessions: await listSessions(session) }));
