import { partnerSearchSchema } from "@/shared/schemas/business";
import { route } from "@/server/http/route";
import { searchBusinesses } from "@/server/modules/business/service";

/** Verified business partners, by category or text. */
export const GET = route({ auth: "user", query: partnerSearchSchema }, async ({ session, query }) => ({ providers: await searchBusinesses(session, query) }));
