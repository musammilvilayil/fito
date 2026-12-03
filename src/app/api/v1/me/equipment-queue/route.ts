import { z } from "zod";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { joinQueue, myQueue } from "@/server/modules/equipment/service";

export const GET = route({ auth: "gym" }, async ({ ctx }) => inGym(ctx, async (tx) => ({ entry: await myQueue(tx, ctx) })));

/** Join the queue for a machine (or start at once when one is free). */
export const POST = route({ auth: "gym", body: z.object({ equipmentId: z.uuid() }) }, async ({ ctx, body }) => inGym(ctx, (tx) => joinQueue(tx, ctx, body.equipmentId)));
