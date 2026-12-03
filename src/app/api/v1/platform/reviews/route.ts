import { route } from "@/server/http/route";
import { reportedReviews } from "@/server/modules/business/service";

export const GET = route({ auth: "user" }, async ({ session }) => ({ reviews: await reportedReviews(session) }));
