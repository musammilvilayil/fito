import { reviewSchema } from "@/shared/schemas/business";
import { route } from "@/server/http/route";
import { saveReview } from "@/server/modules/business/service";

export const POST = route({ auth: "user", body: reviewSchema }, async ({ session, body, params }) => saveReview(session, params.id!, body));
