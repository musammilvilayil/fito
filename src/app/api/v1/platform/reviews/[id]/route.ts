import { reviewModerationSchema } from "@/shared/schemas/business";
import { route } from "@/server/http/route";
import { moderateReview } from "@/server/modules/business/service";

export const POST = route({ auth: "user", body: reviewModerationSchema }, async ({ session, body, params }) => moderateReview(session, params.id!, body.status));
