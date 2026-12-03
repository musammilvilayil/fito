import { NextResponse } from "next/server";
import { cleanTokens } from "@/server/auth/device-accounts";
import { destroySession } from "@/server/auth/session";
import { readDeviceTokens, writeDeviceTokens } from "@/server/http/cookies";
import { route } from "@/server/http/route";

/**
 * Signs out the active account. Other accounts saved on this browser stay
 * signed in, but none is opened automatically: the person picks one (and
 * enters its PIN if it has one) on the accounts screen.
 */
export const POST = route({ auth: "public" }, async ({ req, session }) => {
  if (session) await destroySession(session);
  const { saved } = await cleanTokens({ active: null, saved: readDeviceTokens(req).saved });
  return writeDeviceTokens(NextResponse.json({ data: { ok: true, remaining: saved.length } }), { active: null, saved });
});
