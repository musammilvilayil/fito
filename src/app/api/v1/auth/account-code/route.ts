import { route } from "@/server/http/route";
import { issueAccountCode } from "@/server/modules/members/account-link";

/** A fresh "add me to your gym" code for the signed-in person's QR. */
export const POST = route({ auth: "user" }, async ({ session }) => {
  const { code, expiresAt } = await issueAccountCode(session.user.id);
  return { code, expiresAt: expiresAt.toISOString() };
});
