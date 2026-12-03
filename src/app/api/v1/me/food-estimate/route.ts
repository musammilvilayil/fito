import { route } from "@/server/http/route";
import { estimateFood } from "@/server/modules/nutrition/service";
import { foodEstimateSchema } from "@/shared/schemas/nutrition";

/** AI estimate from a photo and/or description. Nothing is saved until the member logs it. */
export const POST = route({ auth: "gym", body: foodEstimateSchema }, async ({ ctx, body }) => estimateFood(ctx, body));
