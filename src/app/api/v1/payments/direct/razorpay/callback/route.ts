import { NextResponse, type NextRequest } from "next/server";
import { resolveGymContext } from "@/server/auth/context";
import { getSession } from "@/server/auth/page";
import { env } from "@/server/env";
import { AppError } from "@/server/errors";
import { logger } from "@/server/logger";
import { finishRazorpayConnect } from "@/server/modules/payments/direct";

/** Razorpay sends the owner back here with ?code&state after they allow FITO. */
export async function GET(req: NextRequest) {
  const base = env().APP_URL;
  const back = (q: string) => NextResponse.redirect(new URL(`/payments/online?${q}`, base));
  const p = req.nextUrl.searchParams;
  if (p.get("error")) return back(`razorpay=cancelled`);
  const code = p.get("code");
  const state = p.get("state");
  if (!code || !state) return back("razorpay=failed");
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/login?next=/payments/online", base));
  try {
    const gymId = state.split(".")[0] ?? null;
    const r = await resolveGymContext(session, gymId);
    if (r.kind !== "ok") return back("razorpay=failed");
    await finishRazorpayConnect(r.ctx, { code, state });
    return back("razorpay=connected");
  } catch (err) {
    if (err instanceof AppError) return back(`razorpay=failed&message=${encodeURIComponent(err.message)}`);
    logger.error("razorpay_connect_failed", { message: (err as Error).message });
    return back("razorpay=failed");
  }
}
