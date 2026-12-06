import { z } from "zod";
import { optionalEmailField, optionalPhoneField, passwordField, phoneField, requiredText } from "./common";

export const loginSchema = z.object({
  identifier: z.string().trim().min(1, "Enter your email or phone number"),
  password: z.string().min(1, "Enter your password"),
});
export type LoginInput = z.input<typeof loginSchema>;

const contact = {
  email: optionalEmailField,
  phone: optionalPhoneField,
};

/** Single-use proofs from POST /auth/otp/verify (or Google), one per contact being registered. */
const proofs = {
  emailProof: z.string().trim().max(200).optional().nullable(),
  phoneProof: z.string().trim().max(200).optional().nullable(),
};

const otpCode = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "Enter the 6-digit code");

/** Send a sign-up code to an email or phone that isn't on FITO yet. */
export const otpSendSchema = z.discriminatedUnion("channel", [
  z.object({ channel: z.literal("email"), destination: optionalEmailField.refine((v) => Boolean(v), "Enter your email") }),
  z.object({ channel: z.literal("sms"), destination: optionalPhoneField.refine((v) => Boolean(v), "Enter your mobile number") }),
]);
export const otpVerifySchema = z.object({ challengeId: z.string().min(10).max(80), code: otpCode });

/** Signed-in: verify the account's own email or phone. */
export const verifyContactSendSchema = z.object({ channel: z.enum(["email", "sms"]) });
export const verifyContactConfirmSchema = otpVerifySchema;

/** Forgot password: a code to the account's email or phone, then a new password. */
export const forgotStartSchema = z.object({
  identifier: z.string().trim().min(1, "Enter your email or mobile number").max(200),
});
export type ForgotStartInput = z.input<typeof forgotStartSchema>;
export const forgotResetSchema = z.object({
  challengeId: z.string().min(10).max(80),
  code: otpCode,
  password: passwordField,
});
export type ForgotResetInput = z.input<typeof forgotResetSchema>;

/** A member creating their own account (they choose a gym next). */
export const memberSignupSchema = z.object({
  fullName: requiredText("Your name", 120),
  phone: phoneField,
  email: optionalEmailField,
  password: passwordField,
  ...proofs,
});
export type MemberSignupInput = z.input<typeof memberSignupSchema>;

export const gymSearchQuery = z.object({ q: z.string().trim().max(60).optional() });
export const joinGymSchema = z.object({ gymId: z.uuid() });

export const registerSchema = z
  .object({
    fullName: requiredText("Your name", 120),
    ...contact,
    password: passwordField,
    gymName: requiredText("Gym name", 120),
    city: requiredText("City", 80),
    accessCode: z.string().trim().optional().nullable(),
    ...proofs,
  })
  .refine((v) => v.email || v.phone, { message: "Enter an email or phone number", path: ["email"] });
export type RegisterInput = z.input<typeof registerSchema>;

export const acceptInviteSchema = z.object({
  token: z.string().min(10),
  fullName: z.string().trim().max(120).optional(),
  password: passwordField.optional(),
});
export type AcceptInviteInput = z.input<typeof acceptInviteSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().min(10),
  password: passwordField,
});

export const switchGymSchema = z.object({ gymId: z.uuid() });

/** Shared devices: switching between accounts saved on this device. */
export const deviceAccountSchema = z.object({
  sessionId: z.string().min(1),
  pin: z
    .string()
    .regex(/^\d{4,6}$/, "Enter the 4–6 digit PIN")
    .optional(),
});
export const switchPinSchema = z.object({
  pin: z.string().regex(/^\d{4,6}$/, "Use 4 to 6 digits").nullable(),
  currentPassword: z.string().min(1, "Enter your password"),
});
export const revokeSessionsSchema = z.union([z.object({ sessionId: z.string().min(1) }), z.object({ others: z.literal(true) })]);

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password"),
  newPassword: passwordField,
});
