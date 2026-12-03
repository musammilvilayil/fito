import { route } from "@/server/http/route";
import { reportReview } from "@/server/modules/business/service";

/** Flags a review for the FITO team to look at. */
export const POST = route({ auth: "user" }, async ({ session, params }) => reportReview(session, params.id!));
