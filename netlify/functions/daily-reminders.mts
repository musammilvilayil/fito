/**
 * Netlify scheduled function: every day at 9:00 IST it asks the app to send
 * renewal and dues reminders. Needs CRON_SECRET in the site's environment.
 */
async function dailyReminders() {
  const base = process.env.URL ?? process.env.APP_URL;
  const secret = process.env.CRON_SECRET;
  if (!base || !secret) {
    console.error("daily-reminders: URL/APP_URL or CRON_SECRET missing");
    return new Response("not configured", { status: 503 });
  }
  const res = await fetch(`${base}/api/v1/jobs/reminders`, { method: "POST", headers: { authorization: `Bearer ${secret}` } });
  console.log("daily-reminders", res.status, (await res.text()).slice(0, 300));
  return new Response(null, { status: res.ok ? 204 : 502 });
}

export default dailyReminders;

export const config = { schedule: "30 3 * * *" };
