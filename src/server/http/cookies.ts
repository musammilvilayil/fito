import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { addToDevice, parseSaved, serializeSaved, type DeviceTokens } from "../auth/device-accounts";
import { SESSION_COOKIE, SESSION_TTL_DAYS } from "../auth/session";
import { env } from "../env";

/** Other accounts signed in on this browser (HttpOnly; the page never sees the tokens). */
export const ACCOUNTS_COOKIE = "fito_accounts";

/** Secure cookies whenever the app is served over HTTPS (always the case in production). */
function secure() {
  return env().APP_URL.startsWith("https://");
}

const base = () => ({ httpOnly: true, secure: secure(), sameSite: "lax" as const, path: "/" });

export function readDeviceTokens(req: NextRequest): DeviceTokens {
  return { active: req.cookies.get(SESSION_COOKIE)?.value || null, saved: parseSaved(req.cookies.get(ACCOUNTS_COOKIE)?.value) };
}

/** Writes both cookies for the device's accounts (clearing either when empty). */
export function writeDeviceTokens(res: NextResponse, tokens: DeviceTokens, activeExpires?: Date) {
  const longest = new Date(Date.now() + SESSION_TTL_DAYS * 86_400_000);
  if (tokens.active) res.cookies.set(SESSION_COOKIE, tokens.active, { ...base(), expires: activeExpires ?? longest });
  else res.cookies.set(SESSION_COOKIE, "", { ...base(), maxAge: 0 });
  if (tokens.saved.length) res.cookies.set(ACCOUNTS_COOKIE, serializeSaved(tokens.saved), { ...base(), expires: longest });
  else res.cookies.set(ACCOUNTS_COOKIE, "", { ...base(), maxAge: 0 });
  return res;
}

/**
 * Web clients get an HttpOnly cookie. Mobile clients (`?client=mobile`)
 * receive the token in the body and send it as `Authorization: Bearer`
 * (the app keeps its own list of accounts).
 *
 * `?add=1` (Add account) keeps the account that was active on this browser
 * saved for switching; otherwise it is signed out.
 */
export async function sessionResponse(req: NextRequest, session: { token: string; expiresAt: Date }, data: Record<string, unknown> = {}) {
  const isMobile = req.nextUrl.searchParams.get("client") === "mobile";
  if (isMobile) return NextResponse.json({ data: { ...data, token: session.token, expiresAt: session.expiresAt } });
  const tokens = await addToDevice(readDeviceTokens(req), session.token, req.nextUrl.searchParams.get("add") === "1");
  return writeDeviceTokens(NextResponse.json({ data: { ...data, expiresAt: session.expiresAt } }), tokens, session.expiresAt);
}
