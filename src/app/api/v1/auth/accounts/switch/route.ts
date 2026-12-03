import { NextResponse } from "next/server";
import { deviceAccountSchema } from "@/shared/schemas/auth";
import { switchDeviceAccount } from "@/server/auth/device-accounts";
import { readDeviceTokens, writeDeviceTokens } from "@/server/http/cookies";
import { route } from "@/server/http/route";

/** Opens another account saved on this browser (with its PIN when it has one). */
export const POST = route({ auth: "public", body: deviceAccountSchema }, async ({ req, body }) => {
  const tokens = await switchDeviceAccount(readDeviceTokens(req), body.sessionId, body.pin);
  return writeDeviceTokens(NextResponse.json({ data: { ok: true } }), tokens);
});
