import { z } from "zod";

/** What one partner chooses to share with the other. Nothing is shared by default. */
export const PARTNER_SCOPES = ["workouts", "milestones", "progress", "attendance"] as const;
export type PartnerScope = (typeof PARTNER_SCOPES)[number];

export const PARTNER_SCOPE_INFO: Record<PartnerScope, { label: string; description: string }> = {
  workouts: { label: "Workouts", description: "Which workout day you logged and how much of it you finished. Not weights or notes." },
  milestones: { label: "Milestones", description: "Streaks and workout counts, like your 10th workout." },
  progress: { label: "Weight trend", description: "Your weight change over the last 30 days (not your weight itself)." },
  attendance: { label: "Gym visits", description: "Whether you're at the gym now and your visit streak." },
};

export const MAX_PERMANENT_PARTNERS = 10;
export const TEMP_SESSION_MAX_HOURS = 6;

export const CHEERS = ["fire", "muscle", "clap", "star"] as const;
export const CHEER_EMOJI: Record<(typeof CHEERS)[number], string> = { fire: "🔥", muscle: "💪", clap: "👏", star: "⭐" };

const scopes = z.array(z.enum(PARTNER_SCOPES)).max(PARTNER_SCOPES.length).transform((s) => [...new Set(s)]);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => v || null);

export const partnerInviteSchema = z
  .object({
    /** From discovery, or the partner's member code for people who agreed in person. */
    memberId: z.string().min(1).optional(),
    memberCode: z.string().trim().min(1).max(20).optional(),
    kind: z.enum(["permanent", "temporary"]),
    shares: scopes,
    message: optionalText(200),
    startsAt: z.coerce.date().optional(),
    endsAt: z.coerce.date().optional(),
    title: optionalText(80),
  })
  .refine((v) => v.memberId || v.memberCode, { message: "Choose who to invite", path: ["memberId"] })
  .refine((v) => v.kind === "permanent" || (v.startsAt && v.endsAt), { message: "Pick when the session starts and ends", path: ["startsAt"] })
  .refine((v) => v.kind === "permanent" || !v.startsAt || !v.endsAt || v.endsAt > v.startsAt, { message: "The session must end after it starts", path: ["endsAt"] })
  .refine((v) => v.kind === "permanent" || !v.startsAt || !v.endsAt || v.endsAt.getTime() - v.startsAt.getTime() <= TEMP_SESSION_MAX_HOURS * 3_600_000, {
    message: `A session can last up to ${TEMP_SESSION_MAX_HOURS} hours`,
    path: ["endsAt"],
  });

export const partnerResponseSchema = z.object({ accept: z.boolean(), shares: scopes.default([]) });
export const partnerSharesSchema = z.object({ shares: scopes });
export const partnerPrefsSchema = z.object({ discoverable: z.boolean(), headline: optionalText(80) });
export const partnerCheerSchema = z.object({ emoji: z.enum(CHEERS), message: optionalText(140), ref: z.string().max(80).optional().nullable() });
export const partnerReportSchema = z.object({
  memberId: z.string().min(1),
  reason: z.enum(["harassment", "spam", "inappropriate", "safety", "other"]),
  details: optionalText(500),
  block: z.boolean().default(true),
});
export const REPORT_REASON_LABELS = { harassment: "Harassment", spam: "Spam", inappropriate: "Inappropriate behaviour", safety: "Safety concern", other: "Something else" } as const;
export const partnerReportReviewSchema = z.object({ status: z.enum(["reviewed", "dismissed"]) });
