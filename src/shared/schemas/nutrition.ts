import { z } from "zod";
import { optionalIsoDate, optionalText } from "./common";

export const MEALS = ["breakfast", "lunch", "dinner", "snack"] as const;
export type Meal = (typeof MEALS)[number];
export const MEAL_LABELS: Record<Meal, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snacks" };

/** Shown wherever AI food estimates appear. */
export const FOOD_ESTIMATE_NOTE = "Photo and text estimates are approximate. Portion sizes, oil and recipes change the numbers a lot, so check them before saving.";

const optionalInt = (min: number, max: number, label: string) =>
  z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? null : v),
    z.coerce.number({ error: `Enter ${label} as a number` }).int("Whole numbers only").min(min, `At least ${min}`).max(max, `At most ${max}`).nullable(),
  );

/** Trainer guidance for a member: targets, advice and an optional meal pattern. */
export const nutritionPlanSchema = z.object({
  title: z.string().trim().min(3, "Add a short title").max(80),
  dailyCalories: optionalInt(800, 6000, "calories"),
  proteinG: optionalInt(0, 600, "protein"),
  carbsG: optionalInt(0, 900, "carbs"),
  fatG: optionalInt(0, 400, "fat"),
  guidance: z.string().trim().min(10, "Write some guidance (at least 10 characters)").max(2000),
  meals: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Name the meal").max(40),
        time: optionalText(20),
        items: z.string().trim().min(1, "Add what to eat").max(400),
      }),
    )
    .max(8)
    .default([]),
});
export type NutritionPlanInput = z.input<typeof nutritionPlanSchema>;

const macro = z.coerce.number({ error: "Enter a number" }).min(0, "Can't be negative").max(500, "That looks too high");

export const foodLogSchema = z.object({
  loggedOn: optionalIsoDate,
  meal: z.enum(MEALS),
  description: z.string().trim().min(2, "What did you eat?").max(200),
  calories: z.preprocess(
    (v) => (v === "" || v === null ? undefined : v),
    z.coerce.number({ error: "Enter calories" }).int("Whole numbers only").min(0).max(5000, "That looks too high"),
  ),
  proteinG: macro.default(0),
  carbsG: macro.default(0),
  fatG: macro.default(0),
  source: z.enum(["manual", "ai_photo", "ai_text"]).default("manual"),
  aiConfidence: z.enum(["low", "medium", "high"]).nullable().optional(),
});
export type FoodLogInput = z.input<typeof foodLogSchema>;

/** ~2 MB of base64: the app shrinks photos to about 1024 px before sending. */
export const MAX_PHOTO_BASE64 = 2_800_000;

export const foodEstimateSchema = z
  .object({
    description: optionalText(300),
    image: z
      .object({
        mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
        data: z.string().min(100).max(MAX_PHOTO_BASE64, "That photo is too large").regex(/^[A-Za-z0-9+/]+=*$/, "Not a valid image"),
      })
      .nullable()
      .optional(),
  })
  .refine((v) => v.description || v.image, { message: "Add a photo or describe the meal", path: ["description"] });

/** What the model must return for a food estimate. */
export const aiFoodEstimateSchema = z.object({
  isFood: z.boolean(),
  summary: z.string().max(200),
  confidence: z.enum(["low", "medium", "high"]),
  items: z
    .array(
      z.object({
        name: z.string().max(80),
        portion: z.string().max(60),
        calories: z.number().min(0).max(3000),
        proteinG: z.number().min(0).max(300),
        carbsG: z.number().min(0).max(500),
        fatG: z.number().min(0).max(300),
      }),
    )
    .max(12),
  notes: z.string().max(400),
});
export type AiFoodEstimate = z.infer<typeof aiFoodEstimateSchema>;
