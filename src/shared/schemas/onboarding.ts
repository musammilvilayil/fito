import { z } from "zod";
import { BATCHES } from "../batches";
import { LIMITATION_TAGS } from "../exercise-safety";
import { GENDERS } from "./member";
import { isoDate, optionalText } from "./common";
import { EXPERIENCE_LEVELS, FITNESS_GOALS, healthScreeningSchema } from "./workout";

const num = (min: number, max: number, label: string) =>
  z.union([z.number(), z.string()]).transform((v, ctx) => {
    const n = typeof v === "number" ? v : Number(String(v).trim().replace(",", "."));
    if (String(v).trim() === "" || !Number.isFinite(n)) {
      ctx.addIssue({ code: "custom", message: `Enter your ${label.toLowerCase()}` });
      return z.NEVER;
    }
    if (n < min || n > max) {
      ctx.addIssue({ code: "custom", message: `${label} should be between ${min} and ${max}` });
      return z.NEVER;
    }
    return Math.round(n * 10) / 10;
  });

const optionalNum = (min: number, max: number, label: string) =>
  z
    .union([z.number(), z.string()])
    .optional()
    .nullable()
    .transform((v, ctx) => {
      if (v === undefined || v === null || String(v).trim() === "") return null;
      const n = typeof v === "number" ? v : Number(String(v).trim().replace(",", "."));
      if (!Number.isFinite(n) || n < min || n > max) {
        ctx.addIssue({ code: "custom", message: `${label} should be between ${min} and ${max}` });
        return z.NEVER;
      }
      return Math.round(n * 10) / 10;
    });

/** Age in whole years on `today` (both YYYY-MM-DD). */
export function ageOn(dateOfBirth: string, today: string): number {
  const [by, bm, bd] = dateOfBirth.split("-").map(Number) as [number, number, number];
  const [ty, tm, td] = today.split("-").map(Number) as [number, number, number];
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

/** Body mass index, rounded to one decimal, or null when height/weight are missing. */
export function bmi(heightCm: number | null | undefined, weightKg: number | null | undefined): number | null {
  if (!heightCm || !weightKg) return null;
  const m = heightCm / 100;
  return Math.round((weightKg / (m * m)) * 10) / 10;
}

export function bmiBand(value: number): { label: string; tone: "info" | "success" | "warning" | "danger" } {
  if (value < 18.5) return { label: "Underweight", tone: "info" };
  if (value < 25) return { label: "Healthy range", tone: "success" };
  if (value < 30) return { label: "Overweight", tone: "warning" };
  return { label: "Obese range", tone: "danger" };
}

export const aboutStepSchema = z.object({
  gender: z.enum(GENDERS, { error: "Choose one" }),
  dateOfBirth: z.string().min(1, "Enter your date of birth").pipe(isoDate).refine((d) => {
    const age = ageOn(d, new Date().toISOString().slice(0, 10));
    return age >= 10 && age <= 100;
  }, "Enter your real date of birth"),
});

export const bodyStepSchema = z.object({
  heightCm: num(100, 250, "Height"),
  weightKg: num(20, 300, "Weight"),
  targetWeightKg: optionalNum(20, 300, "Target weight"),
});

export const goalStepSchema = z.object({
  fitnessGoal: z.enum(FITNESS_GOALS, { error: "Pick your main goal" }),
  experienceLevel: z.enum(EXPERIENCE_LEVELS, { error: "Pick your level" }),
});

export const routineStepSchema = z.object({
  trainingDaysPerWeek: z.coerce.number().int().min(1).max(7),
  sessionMinutes: z.coerce.number().int().min(20).max(180),
  batch: z.enum(BATCHES),
});

export const healthStepSchema = z.object({
  limitationTags: z.array(z.enum(LIMITATION_TAGS)).default([]),
  limitations: optionalText(500),
  health: healthScreeningSchema,
});

/** Everything a new member fills in once after joining a gym. */
export const onboardingSchema = aboutStepSchema
  .extend(bodyStepSchema.shape)
  .extend(goalStepSchema.shape)
  .extend(routineStepSchema.shape)
  .extend(healthStepSchema.shape);
export type OnboardingInput = z.input<typeof onboardingSchema>;
