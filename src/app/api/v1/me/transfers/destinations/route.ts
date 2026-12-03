import { gymSearchQuery } from "@/shared/schemas/auth";
import { route } from "@/server/http/route";
import { transferDestinations } from "@/server/modules/transfers/service";

/** Gyms that accept transfers, by name or city (the member's current gym is left out). */
export const GET = route({ auth: "user", query: gymSearchQuery }, async ({ session, query }) => ({ gyms: await transferDestinations(session, query.q) }));
