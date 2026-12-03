import { partnerInviteSchema } from "@/shared/schemas/partners";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { invitePartner, myPartners } from "@/server/modules/partners/service";

/** Workout partners, sessions and open invites. */
export const GET = route({ auth: "gym" }, async ({ ctx }) => inGym(ctx, (tx) => myPartners(tx, ctx)));

/** Invites a member (permanent partner, or one temporary session). */
export const POST = route({ auth: "gym", body: partnerInviteSchema }, async ({ ctx, body }) => inGym(ctx, (tx) => invitePartner(tx, ctx, body)));
