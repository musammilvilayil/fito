import { NextResponse, type NextRequest } from "next/server";
import { AppError } from "@/server/errors";
import { env } from "@/server/env";
import { readDeviceTokens, writeDeviceTokens } from "@/server/http/cookies";
import { clientIp } from "@/server/http/route";
import { addToDevice } from "@/server/auth/device-accounts";
import { GOOGLE_SIGNUP_COOKIE, GOOGLE_STATE_COOKIE, googleCallback } from "@/server/modules/auth/google";
import { logger } from "@/server/logger";

/** Google sends the browser back here with ?code&state. */
export async function GET(req: NextRequest) {
  const base = env().APP_URL;
  const secure = base.startsWith("https://");
  const p = req.nextUrl.searchParams;
  const fail = (message: string) => {
    const res = NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(message)}`, base));
    res.cookies.set(GOOGLE_STATE_COOKIE, "", { path: "/api/v1/auth/google", maxAge: 0 });
    return res;
  };
  if (p.get("error")) return fail("Google sign-in was cancelled.");
  const code = p.get("code");
  const state = p.get("state");
  if (!code || !state) return fail("Google sign-in failed. Try again.");

  try {
    const out = await googleCallback(
      { code, state, cookie: req.cookies.get(GOOGLE_STATE_COOKIE)?.value },
      { ip: clientIp(req), userAgent: req.headers.get("user-agent") },
    );
    if (out.kind === "signup") {
      const target = out.intent === "register" ? "/register?google=1" : "/signup?google=1";
      const res = NextResponse.redirect(new URL(target, base));
      res.cookies.set(GOOGLE_STATE_COOKIE, "", { path: "/api/v1/auth/google", maxAge: 0 });
      res.cookies.set(GOOGLE_SIGNUP_COOKIE, out.proof, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 1800 });
      return res;
    }
    const res = NextResponse.redirect(new URL(out.next ?? "/go", base));
    res.cookies.set(GOOGLE_STATE_COOKIE, "", { path: "/api/v1/auth/google", maxAge: 0 });
    const tokens = await addToDevice(readDeviceTokens(req), out.token, false);
    return writeDeviceTokens(res, tokens, out.expiresAt);
  } catch (err) {
    if (err instanceof AppError) return fail(err.message);
    logger.error("google_callback_failed", { message: (err as Error).message });
    return fail("Google sign-in failed. Try again.");
  }
}
