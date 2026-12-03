import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { partnerFeed } from "@/server/modules/partners/service";

/** What partners share with you right now, and cheers you received. */
export const GET = route({ auth: "gym" }, async ({ ctx }) => inGym(ctx, (tx) => partnerFeed(tx, ctx)));
