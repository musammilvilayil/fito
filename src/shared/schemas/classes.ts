import { z } from "zod";
import { isoDate, optionalText, requiredText } from "./common";

export const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time like 07:30");

export const gymClassSchema = z.object({
  name: requiredText("Class name", 60),
  description: optionalText(300),
  trainerStaffId: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v ? v : null)),
  weekdays: z.array(z.coerce.number().int().min(0).max(6)).min(1, "Pick at least one day").max(7),
  startTime: hhmm,
  durationMinutes: z.coerce.number().int().min(15, "At least 15 minutes").max(240),
  capacity: z.coerce.number().int().min(1, "At least 1").max(500),
  location: optionalText(60),
});
export type GymClassInput = z.input<typeof gymClassSchema>;

/** Editing one weekly slot (a single weekday). */
export const gymClassUpdateSchema = gymClassSchema.omit({ weekdays: true }).extend({
  weekday: z.coerce.number().int().min(0).max(6),
});

export const classBookingSchema = z.object({ classId: z.string().min(1), date: isoDate });
export const rosterQuery = z.object({ date: isoDate });
export const classCancelDateSchema = z.object({ date: isoDate, reason: optionalText(200) });

/** How far ahead members can book. */
export const BOOKING_DAYS_AHEAD = 7;
