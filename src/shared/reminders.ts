import { addDays, diffDays, type ISODate } from "./dates";

export type ReminderKind = "expiring_7" | "expiring_1" | "expired" | "dues";

/**
 * Which reminders a member should get today. Windows (not single days) so a
 * day the job didn't run is caught up the next day; the reminder log makes
 * each one go out once.
 *
 * - expiring_7: membership ends in 2–7 days
 * - expiring_1: ends today or tomorrow
 * - expired: ended 1–3 days ago and nothing newer is booked
 * - dues: money owed on a membership that started at least 3 days ago, once a week
 */
export function remindersDue(input: {
  today: ISODate;
  /** Last day covered by the member's active memberships, or null. */
  validUntil: ISODate | null;
  frozen: boolean;
  duePaise: number;
  /** Start of the oldest membership with money owed. */
  dueSince: ISODate | null;
}): { kind: ReminderKind; key: string }[] {
  const out: { kind: ReminderKind; key: string }[] = [];
  const { today, validUntil } = input;
  if (validUntil && !input.frozen) {
    const left = diffDays(today, validUntil);
    if (left >= 2 && left <= 7) out.push({ kind: "expiring_7", key: validUntil });
    else if (left >= 0 && left <= 1) out.push({ kind: "expiring_1", key: validUntil });
    else if (left <= -1 && left >= -3) out.push({ kind: "expired", key: validUntil });
  }
  if (input.duePaise > 0 && input.dueSince && input.dueSince <= addDays(today, -3)) {
    out.push({ kind: "dues", key: weekKey(today) });
  }
  return out;
}

/** "2026-W49": the ISO week, so dues reminders go out at most once a week. */
export function weekKey(date: ISODate): string {
  const d = new Date(`${date}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - day + 3); // Thursday decides the ISO year
  const year = d.getUTCFullYear();
  const jan1 = Date.UTC(year, 0, 1);
  const week = Math.floor((d.getTime() - jan1) / 86_400_000 / 7) + 1;
  return `${year}-W${String(week).padStart(2, "0")}`;
}
