import { z } from "zod";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { myNutrition } from "@/server/modules/nutrition/service";
import { optionalIsoDate } from "@/shared/schemas/common";

/** The member's guidance, a day's food log and the last 7 days. */
export const GET = route({ auth: "gym", query: z.object({ date: optionalIsoDate }) }, async ({ ctx, query }) => inGym(ctx, (tx) => myNutrition(tx, ctx, query.date ?? undefined)));
