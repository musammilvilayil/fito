import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { archiveNutritionPlan, memberNutrition, saveNutritionPlan } from "@/server/modules/nutrition/service";
import { nutritionPlanSchema } from "@/shared/schemas/nutrition";

/** A member's guidance and recent food log, for their trainer or managers. */
export const GET = route({ auth: "gym" }, async ({ ctx, params }) => inGym(ctx, (tx) => memberNutrition(tx, ctx, params.id!)));

/** Replace the member's nutrition guidance. */
export const POST = route({ auth: "gym", body: nutritionPlanSchema }, async ({ ctx, params, body }) => inGym(ctx, (tx) => saveNutritionPlan(tx, ctx, params.id!, body)));

/** Stop showing guidance to the member. */
export const DELETE = route({ auth: "gym" }, async ({ ctx, params }) => inGym(ctx, (tx) => archiveNutritionPlan(tx, ctx, params.id!)));
