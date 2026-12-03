import { partnerPrefsSchema } from "@/shared/schemas/partners";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { getPartnerPrefs, setPartnerPrefs } from "@/server/modules/partners/service";

export const GET = route({ auth: "gym" }, async ({ ctx }) => inGym(ctx, (tx) => getPartnerPrefs(tx, ctx)));

/** Whether other members can find you, and your one-line intro. */
export const POST = route({ auth: "gym", body: partnerPrefsSchema }, async ({ ctx, body }) => inGym(ctx, (tx) => setPartnerPrefs(tx, ctx, body)));
