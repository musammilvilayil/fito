import { transferRequestSchema } from "@/shared/schemas/transfer";
import { route } from "@/server/http/route";
import { myTransfers, requestTransfer } from "@/server/modules/transfers/service";

/** The signed-in member's Gym Transfers, newest first. */
export const GET = route({ auth: "user" }, async ({ session }) => ({ transfers: await myTransfers(session) }));

/** Asks to move this account's membership to another gym. Starts with the current gym's approval. */
export const POST = route({ auth: "user", body: transferRequestSchema }, async ({ session, body }) => requestTransfer(session, body));
