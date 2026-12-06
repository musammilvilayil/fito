import { route } from "@/server/http/route";
import { verificationStatus } from "@/server/modules/auth/verification";

/** Whether the signed-in account's email and phone are verified. */
export const GET = route({ auth: "user" }, async ({ session }) => verificationStatus(session.user.id));
