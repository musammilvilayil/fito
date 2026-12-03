import { route } from "@/server/http/route";
import { partnerReviewsForOwner } from "@/server/modules/business/service";

export const GET = route({ auth: "user" }, async ({ session }) => ({ reviews: await partnerReviewsForOwner(session) }));
