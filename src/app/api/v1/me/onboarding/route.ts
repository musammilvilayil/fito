import { onboardingSchema } from "@/shared/schemas/onboarding";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { completeOnboarding } from "@/server/modules/onboarding/service";

/** First-time setup after a member joins: personal details, body, goal, routine and health. */
export const POST = route({ auth: "gym", body: onboardingSchema }, async ({ ctx, body }) => inGym(ctx, (tx) => completeOnboarding(tx, ctx, body)));
