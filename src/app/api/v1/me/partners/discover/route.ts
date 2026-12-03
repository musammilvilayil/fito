import { gymSearchQuery } from "@/shared/schemas/auth";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { discoverPartners } from "@/server/modules/partners/service";

/** Members of this gym open to partnering (first name and initial only). */
export const GET = route({ auth: "gym", query: gymSearchQuery }, async ({ ctx, query }) => inGym(ctx, async (tx) => ({ members: await discoverPartners(tx, ctx, query.q) })));
