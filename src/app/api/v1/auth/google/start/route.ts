import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/server/env";
import { GOOGLE_STATE_COOKIE, googleAuthStart, googleEnabled, type GoogleIntent } from "@/server/modules/auth/google";
import { safeNext } from "@/shared/safe-next";

/** Sends the browser to Google. ?intent=login|signup|register&next=/path */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const intent: GoogleIntent = p.get("intent") === "register" ? "register" : p.get("intent") === "signup" ? "signup" : "login";
  if (!googleEnabled()) {
    return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent("Google sign-in isn't set up yet.")}`, env().APP_URL));
  }
  const { url, cookie } = googleAuthStart(intent, safeNext(p.get("next")));
  const res = NextResponse.redirect(url);
  res.cookies.set(GOOGLE_STATE_COOKIE, cookie, {
    httpOnly: true,
    secure: env().APP_URL.startsWith("https://"),
    sameSite: "lax",
    path: "/api/v1/auth/google",
    maxAge: 600,
  });
  return res;
}
