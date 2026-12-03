import { NextResponse } from "next/server";
import { deviceAccountSchema } from "@/shared/schemas/auth";
import { removeDeviceAccount } from "@/server/auth/device-accounts";
import { readDeviceTokens, writeDeviceTokens } from "@/server/http/cookies";
import { route } from "@/server/http/route";

/** Signs an account out and removes it from this browser. */
export const POST = route({ auth: "public", body: deviceAccountSchema.pick({ sessionId: true }) }, async ({ req, body }) => {
  const tokens = await removeDeviceAccount(readDeviceTokens(req), body.sessionId);
  return writeDeviceTokens(NextResponse.json({ data: { ok: true, signedIn: Boolean(tokens.active) } }), tokens);
});
