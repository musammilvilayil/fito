import { NextResponse } from "next/server";
import { listDeviceAccounts } from "@/server/auth/device-accounts";
import { readDeviceTokens, writeDeviceTokens } from "@/server/http/cookies";
import { route } from "@/server/http/route";

/** Accounts signed in on this browser (names and masked contact only; never tokens). */
export const GET = route({ auth: "public" }, async ({ req }) => {
  const { accounts, tokens } = await listDeviceAccounts(readDeviceTokens(req));
  return writeDeviceTokens(NextResponse.json({ data: { accounts } }), tokens);
});
