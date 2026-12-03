import "server-only";
import { addDays } from "@/shared/dates";
import { batchHoursOf } from "@/shared/batches";
import type { GymContext } from "../../auth/context";
import type { Tx } from "../../db/scope";
import { gymToday } from "../members/service";
import { notifyStaff } from "../notifications/service";
import { insideNow, reconcileStaleVisits } from "./service";

export type CrowdLevel = "empty" | "quiet" | "moderate" | "busy" | "very_busy";
export const CROWD_LABELS: Record<CrowdLevel, string> = { empty: "Empty", quiet: "Quiet", moderate: "Moderate", busy: "Busy", very_busy: "Very busy" };

function levelFor(inside: number, capacity: number): CrowdLevel {
  const ratio = inside / capacity;
  return inside === 0 ? "empty" : ratio < 0.3 ? "quiet" : ratio < 0.6 ? "moderate" : ratio < 0.85 ? "busy" : "very_busy";
}

/**
 * How busy the gym is right now, and how busy it usually is through today.
 * Aggregates only (no names), so anyone in the gym, members included, may
 * see it. It is an ESTIMATE: "inside now" counts check-ins without a
 * check-out from the last typical visit length; people who forget to scan
 * out are closed automatically after twice that length.
 */
export async function gymCrowd(tx: Tx, ctx: GymContext) {
  const tz = ctx.gym.timezone;
  const today = gymToday(ctx);
  await reconcileStaleVisits(tx, ctx);
  const inside = await insideNow(tx, ctx);
  const capacity = ctx.gym.settings.crowdCapacity ?? 40;
  const alertAt = Math.ceil((capacity * (ctx.gym.settings.crowdAlertPercent ?? 90)) / 100);
  const level = levelFor(inside, capacity);
  const hourNow = Number(new Date().toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: tz }));

  // Same weekday over the last 8 weeks: average check-ins per hour.
  const since = addDays(today, -56);
  const rows = await tx.attendance
    .aggregate<{ _id: { d: string; h: number }; n: number }>([
      { $match: { checkInDate: { $gte: since, $lte: today } } },
      { $group: { _id: { d: "$checkInDate", h: "$checkInHour" }, n: { $sum: 1 } } },
    ])
    .toArray();
  const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
  const todayDow = weekday(today);
  const sameDays = new Set(rows.filter((r) => r._id.d < today && weekday(r._id.d) === todayDow).map((r) => r._id.d));
  const typicalSum = new Map<number, number>();
  const sofar = new Map<number, number>();
  for (const r of rows) {
    if (r._id.d === today) sofar.set(r._id.h, (sofar.get(r._id.h) ?? 0) + r.n);
    else if (sameDays.has(r._id.d)) typicalSum.set(r._id.h, (typicalSum.get(r._id.h) ?? 0) + r.n);
  }
  const days = Math.max(sameDays.size, 1);
  const hours = Array.from({ length: 19 }, (_, i) => i + 5); // 5 am – 11 pm
  const byHour = hours.map((h) => ({ hour: h, typical: Math.round(((typicalSum.get(h) ?? 0) / days) * 10) / 10, today: sofar.get(h) ?? 0 }));
  const busiest = [...byHour].sort((a, b) => b.typical - a.typical).filter((h) => h.typical > 0).slice(0, 2).map((h) => h.hour).sort((a, b) => a - b);
  // A quieter time later today, if there is one.
  const later = byHour.filter((h) => h.hour > hourNow && h.typical > 0);
  const quietLater = later.length ? later.reduce((best, h) => (h.typical < best.typical ? h : best)).hour : null;

  return {
    inside,
    capacity,
    level,
    estimated: true as const,
    atCapacityAlert: inside >= alertAt,
    alertAt,
    hourNow,
    byHour,
    busiestHours: busiest,
    quietLater,
    batches: batchHoursOf(ctx.gym.settings),
    updatedAt: new Date().toISOString(),
  };
}
export type GymCrowd = Awaited<ReturnType<typeof gymCrowd>>;

/** Tells managers once when the estimated crowd reaches the alert threshold. */
export async function maybeAlertCapacity(tx: Tx, ctx: GymContext) {
  const capacity = ctx.gym.settings.crowdCapacity ?? 40;
  const alertAt = Math.ceil((capacity * (ctx.gym.settings.crowdAlertPercent ?? 90)) / 100);
  const inside = await insideNow(tx, ctx);
  if (inside !== alertAt) return;
  await notifyStaff(tx, ctx.gym.id, ["owner", "manager", "receptionist"], {
    type: "crowd.alert",
    title: `The gym is nearly full: about ${inside} of ${capacity} inside`,
    body: "Estimated from check-ins. Consider pausing walk-ins or opening more space.",
    link: "/attendance",
  }, ctx.user.id);
}
