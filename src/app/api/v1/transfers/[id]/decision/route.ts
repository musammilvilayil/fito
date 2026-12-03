import { transferDecisionSchema } from "@/shared/schemas/transfer";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { decideTransfer } from "@/server/modules/transfers/service";

/** The current gym releases or holds the member; the new gym accepts (with its plan and start date) or declines. */
export const POST = route({ auth: "gym", permission: "transfers.approve", body: transferDecisionSchema }, async ({ ctx, params, body }) =>
  inGym(ctx, (tx) => decideTransfer(tx, ctx, params.id!, body)),
);
