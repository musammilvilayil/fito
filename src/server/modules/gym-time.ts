import type { ISODate } from "@/shared/dates";
import type { GymContext } from "../auth/context";
import { todayIn } from "@/shared/dates";

/** Gym-local calendar date of an instant. */
export function localDateOf(at: Date, timeZone: string): ISODate {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** Gym-local hour (0–23) of an instant. */
export function localHourOf(at: Date, timeZone: string): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(at));
}

/** UTC instant for a wall-clock time on a date in the gym's time zone. */
export function zonedTime(date: ISODate, time: string, timeZone: string): Date {
  const guess = new Date(`${date}T${time}:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(guess);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asLocal = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return new Date(guess.getTime() - (asLocal - guess.getTime()));
}

/** The instant the current gym-local calendar month began (for monthly quotas). */
export function gymMonthStart(ctx: GymContext): Date {
  return zonedTime(`${todayIn(ctx.gym.timezone).slice(0, 8)}01` as ISODate, "00:00", ctx.gym.timezone);
}

/** The instant the current gym-local day began. */
export function gymDayStart(ctx: GymContext): Date {
  return zonedTime(todayIn(ctx.gym.timezone), "00:00", ctx.gym.timezone);
}
