import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { endLink } from "@/server/modules/partners/service";

/** Removes a partner, ends a session early, or withdraws/declines an invite. */
export const POST = route({ auth: "gym" }, async ({ ctx, params }) => inGym(ctx, (tx) => endLink(tx, ctx, params.id!)));
