import { addDays, addMonths, type ISODate } from "./dates";

/**
 * What a member pays online. FITO's fee (default 7%, Razorpay's charges
 * included) is added on top of the gym's price, so the gym receives its full
 * price: ₹500 → member pays ₹535, gym gets ₹500. Rounded to the nearest
 * paisa.
 */
export function onlineCharge(basePaise: number, feePercent: number) {
  const feePaise = Math.round((basePaise * feePercent) / 100);
  return { basePaise, feePaise, chargePaise: basePaise + feePaise };
}

/** Last day of a new gym's free trial (no FITO fee on online payments). */
export function trialEndsOn(registeredOn: ISODate, trialDays: number): ISODate {
  return addDays(registeredOn, Math.max(0, trialDays - 1));
}

export type SettlementSchedule = "daily" | "monthly";

/**
 * The day a payment's gym share is released. Daily: the day after the
 * payment (a day's hold leaves time to refund a mistaken payment). Monthly:
 * `day` of the month after the payment (December settles on 5 January with
 * day 5).
 */
export function settlementDateFor(paidOn: ISODate, day: number, schedule: SettlementSchedule = "monthly"): ISODate {
  if (schedule === "daily") return addDays(paidOn, 1);
  const firstOfNext = addMonths(`${paidOn.slice(0, 7)}-01` as ISODate, 1);
  return `${firstOfNext.slice(0, 8)}${String(day).padStart(2, "0")}` as ISODate;
}

/**
 * Razorpay subscription period for a gym plan, or null when the plan is too
 * short for autopay (Razorpay's daily plans need at least 7 days).
 */
export function autopayPeriod(unit: "days" | "months", value: number): { period: "daily" | "weekly" | "monthly"; interval: number; totalCount: number } | null {
  if (unit === "months") return { period: "monthly", interval: value, totalCount: Math.max(1, Math.floor(60 / value)) };
  if (value % 7 === 0) return { period: "weekly", interval: value / 7, totalCount: Math.max(1, Math.floor(260 / (value / 7))) };
  if (value >= 7) return { period: "daily", interval: value, totalCount: Math.max(1, Math.floor(1825 / value)) };
  return null;
}
