import { z } from "zod";
import { UTR_PATTERN, VPA_PATTERN, normaliseVpa } from "../upi";
import { requiredText } from "./common";

export const upiSettingsSchema = z.object({
  vpa: z
    .string()
    .trim()
    .min(1, "Enter your UPI ID")
    .regex(VPA_PATTERN, "A UPI ID looks like name@okaxis")
    .transform(normaliseVpa),
  payeeName: requiredText("Name on the account", 50),
});
export type UpiSettingsInput = z.input<typeof upiSettingsSchema>;

/** Which way members pay in the app. "route" = through FITO's Razorpay (needs FITO's approval). */
export const directMethodSchema = z.object({ method: z.enum(["razorpay", "upi", "route"]) });

export const upiClaimSchema = z.discriminatedUnion("purpose", [
  z.object({ purpose: z.literal("dues"), membershipId: z.uuid(), utr: z.string().trim().regex(UTR_PATTERN, "The UPI reference is the 12-digit number in your UPI app") }),
  z.object({ purpose: z.literal("renewal"), planId: z.uuid(), utr: z.string().trim().regex(UTR_PATTERN, "The UPI reference is the 12-digit number in your UPI app") }),
]);

export const upiDecisionSchema = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("confirm") }),
  z.object({ decision: z.literal("reject"), reason: requiredText("Reason", 200) }),
]);
