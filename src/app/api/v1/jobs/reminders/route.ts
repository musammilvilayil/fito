import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { env } from "@/server/env";
import { route } from "@/server/http/route";
import { runDailyReminders } from "@/server/modules/reminders/service";

export const maxDuration = 60;

function authorised(header: string | null): boolean {
  const secret = env().CRON_SECRET;
  if (!secret || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Daily renewal and dues reminders. Called by the Netlify scheduled function
 * (netlify/functions/daily-reminders.mts) or a Vercel cron, with
 * "Authorization: Bearer <CRON_SECRET>".
 */
async function run(req: Request) {
  if (!env().CRON_SECRET) return NextResponse.json({ error: { code: "not_configured", message: "CRON_SECRET isn't set." } }, { status: 503 });
  if (!authorised(req.headers.get("authorization"))) return NextResponse.json({ error: { code: "unauthorized", message: "Unauthorized" } }, { status: 401 });
  return runDailyReminders();
}

export const GET = route({ auth: "public" }, ({ req }) => run(req));
export const POST = route({ auth: "public" }, ({ req }) => run(req));
