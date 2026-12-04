import "server-only";
import { env } from "@/server/env";
import { withoutTransaction } from "@/server/db/scope";
import { logger } from "@/server/logger";

/** Logins created by `npm run db:seed-demo` (see scripts/demo-seed.ts). */
const DEMO_ACCOUNTS = [
  { role: "Owner", email: "demo.owner@example.com", lands: "Dashboard, money, staff and settings" },
  { role: "Trainer", email: "demo.trainer@example.com", lands: "Assigned members and workout approvals" },
  { role: "Front desk", email: "demo.desk@example.com", lands: "Members, payments and check-in" },
  { role: "Member", email: "demo.member@example.com", lands: "The member app" },
] as const;

export type DemoLogin = { role: string; email: string; password: string; lands: string };

/**
 * Demo logins shown on the sign-in page, only when SHOW_DEMO_LOGINS=true and
 * the demo gym exists. Never turn this on for a site real gyms use.
 */
export async function demoLogins(): Promise<{ gymName: string; logins: DemoLogin[] } | null> {
  const e = env();
  if (!e.SHOW_DEMO_LOGINS) return null;
  try {
    return await withoutTransaction({}, async (tx) => {
      const gym = await tx.gyms.findOne({ "settings.demo": true } as never, { projection: { name: 1 } });
      if (!gym) return null;
      const found = await tx.users.find({ email: { $in: DEMO_ACCOUNTS.map((a) => a.email) } } as never, { projection: { email: 1 } }).toArray();
      const emails = new Set(found.map((u) => (u as { email?: string | null }).email));
      const logins = DEMO_ACCOUNTS.filter((a) => emails.has(a.email)).map((a) => ({ ...a, password: e.DEMO_PASSWORD }));
      return logins.length ? { gymName: (gym as { name: string }).name, logins } : null;
    });
  } catch (err) {
    logger.warn("demo logins unavailable", { error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}
