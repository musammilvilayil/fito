import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { gymTransfers } from "@/server/modules/transfers/service";

/** Transfers out of and into the active gym. */
export const GET = route({ auth: "gym" }, async ({ ctx }) => inGym(ctx, (tx) => gymTransfers(tx, ctx)));
