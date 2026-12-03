import { route } from "@/server/http/route";
import { cancelTransfer } from "@/server/modules/transfers/service";

/** The member withdraws an open transfer request. */
export const POST = route({ auth: "user" }, async ({ session, params }) => cancelTransfer(session, params.id!));
