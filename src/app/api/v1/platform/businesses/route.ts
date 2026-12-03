import { z } from "zod";
import { route } from "@/server/http/route";
import { platformBusinesses } from "@/server/modules/business/service";

const query = z.object({ status: z.enum(["draft", "pending_review", "verified", "rejected", "suspended"]).optional() });

export const GET = route({ auth: "user", query }, async ({ session, query }) => ({ businesses: await platformBusinesses(session, query.status) }));
