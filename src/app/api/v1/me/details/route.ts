import { memberSelfUpdateSchema } from "@/shared/schemas/member";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { updateOwnDetails } from "@/server/modules/portal/service";

/** The signed-in member edits their own personal details. */
export const PATCH = route({ auth: "gym", body: memberSelfUpdateSchema }, async ({ ctx, body }) => inGym(ctx, (tx) => updateOwnDetails(tx, ctx, body)));
