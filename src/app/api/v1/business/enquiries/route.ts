import { z } from "zod";
import { route } from "@/server/http/route";
import { partnerInbox } from "@/server/modules/business/service";

const query = z.object({ status: z.enum(["new", "responded", "booked", "closed", "cancelled"]).optional() });

export const GET = route({ auth: "user", query }, async ({ session, query }) => ({ enquiries: await partnerInbox(session, query.status) }));
