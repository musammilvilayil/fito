import { z } from "zod";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { updateQueueEntry } from "@/server/modules/equipment/service";

export const POST = route({ auth: "gym", body: z.object({ action: z.enum(["start", "finish", "leave"]) }) }, async ({ ctx, body, params }) =>
  inGym(ctx, (tx) => updateQueueEntry(tx, ctx, params.id!, body.action)),
);
