import { z } from "zod";

export const TRANSFER_DATA_CATEGORIES = ["profile", "fitness_profile", "workout_history", "progress", "health_screening"] as const;
export type TransferDataCategory = (typeof TRANSFER_DATA_CATEGORIES)[number];

/** What each category shares with the new gym (shown on the consent screen). */
export const TRANSFER_CATEGORY_INFO: Record<TransferDataCategory, { label: string; description: string; sensitive?: boolean; required?: boolean }> = {
  profile: {
    label: "Basic profile",
    description: "Name, mobile number, email, gender, date of birth, address and emergency contact. Needed to set up your membership.",
    required: true,
  },
  fitness_profile: { label: "Fitness profile", description: "Goal, experience level, training days, session length, preferences and reported limitations." },
  workout_history: { label: "Workout history", description: "Your past workout plans and the workouts you logged." },
  progress: { label: "Body progress", description: "Weigh-ins and body measurements." },
  health_screening: {
    label: "Health screening",
    description: "Your health questionnaire answers and any medical clearance note. Only share this if you want the new gym's trainers to see it.",
    sensitive: true,
  },
};

/** Bump when the consent wording changes; the version is stored with each consent. */
export const TRANSFER_CONSENT_VERSION = "2026-12-v1";
export const TRANSFER_EXPIRY_DAYS = 14;

export const TRANSFER_STATUS_LABELS = {
  pending_current_gym: "Waiting for your current gym",
  pending_destination_gym: "Waiting for the new gym",
  pending_member_consent: "Waiting for your consent",
  completed: "Completed",
  rejected: "Declined",
  cancelled: "Cancelled",
  expired: "Expired",
} as const;
export type TransferStatus = keyof typeof TRANSFER_STATUS_LABELS;
export const OPEN_TRANSFER_STATUSES: TransferStatus[] = ["pending_current_gym", "pending_destination_gym", "pending_member_consent"];

export const transferRequestSchema = z.object({
  toGymId: z.string().min(1, "Choose the gym you're moving to"),
  reason: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((v) => v || null),
});

export const transferDecisionSchema = z
  .object({
    approve: z.boolean(),
    note: z
      .string()
      .trim()
      .max(500)
      .optional()
      .transform((v) => v || null),
    // Destination gym only: its own plan, start date and admission fee.
    planId: z.string().min(1).nullable().optional(),
    startDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date")
      .nullable()
      .optional(),
    chargeAdmission: z.boolean().optional(),
  })
  .refine((d) => d.approve || Boolean(d.note), { message: "Tell the member why (they'll see this note).", path: ["note"] });

export const transferConsentSchema = z.object({
  categories: z.array(z.enum(TRANSFER_DATA_CATEGORIES)).refine((c) => c.includes("profile"), "Your basic profile is needed to set up the new membership."),
  confirm: z.literal(true, { message: "Confirm that you understand the transfer." }),
});
