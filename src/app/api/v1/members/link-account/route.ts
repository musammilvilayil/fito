import { z } from "zod";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { linkAccountCode } from "@/server/modules/members/account-link";

const body = z.object({
  code: z.string().trim().min(1).max(200),
  memberId: z.uuid().nullable().optional().transform((v) => v ?? null),
});

/** Staff add the person whose FITO QR they scanned: link an existing member (memberId) or add a new one. */
export const POST = route({ auth: "gym", body }, async ({ ctx, body }) => inGym(ctx, (tx) => linkAccountCode(tx, ctx, body)));
