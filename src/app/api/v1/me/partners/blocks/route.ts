import { z } from "zod";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { blockMember, listBlocked, unblockMember } from "@/server/modules/partners/service";

const body = z.object({ memberId: z.string().min(1), block: z.boolean() });

export const GET = route({ auth: "gym" }, async ({ ctx }) => inGym(ctx, async (tx) => ({ blocked: await listBlocked(tx, ctx) })));

/** Blocks (ending every partner link) or unblocks a member. */
export const POST = route({ auth: "gym", body }, async ({ ctx, body }) =>
  inGym(ctx, (tx) => (body.block ? blockMember(tx, ctx, body.memberId) : unblockMember(tx, ctx, body.memberId))),
);
