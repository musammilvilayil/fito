import { z } from "zod";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { checkUpiId, removeUpi, saveUpi } from "@/server/modules/payments/direct";
import { upiSettingsSchema } from "@/shared/schemas/direct-pay";

/** Check a UPI ID (bank and, when possible, the account holder's name) without saving it. */
export const GET = route(
  { auth: "gym", permission: "gym.manage", query: z.object({ vpa: upiSettingsSchema.shape.vpa }) },
  async ({ ctx, query }) => checkUpiId(ctx, query.vpa),
);

/** Save the gym's UPI ID and switch members to paying it directly. */
export const PUT = route({ auth: "gym", permission: "gym.manage", body: upiSettingsSchema }, async ({ ctx, body }) => saveUpi(ctx, body));

export const DELETE = route({ auth: "gym", permission: "gym.manage" }, async ({ ctx }) => inGym(ctx, (tx) => removeUpi(tx, ctx)));
