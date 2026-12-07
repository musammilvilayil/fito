import "server-only";
import { normalizePhone } from "@/shared/phone";
import { hashPassword } from "../../auth/crypto";
import { createSession, rateLimit, type SessionInfo } from "../../auth/session";
import { withoutTransaction, withScope, type Tx } from "../../db/scope";
import type { UserDoc } from "../../db/types";
import { badRequest, conflict } from "../../errors";
import { logger } from "../../logger";
import { checkOtp, consumeProof, issueOtp, issueProof, maskDestination } from "./otp";
import type { OtpChannel } from "./otp-delivery";

type Meta = { ip: string; userAgent: string | null };

const fieldOf = (channel: OtpChannel) => (channel === "email" ? "email" : "phone");

/* ------------------------------------------------------------- sign-up */

/** Step 1 of sign-up: a code to an email or phone that no FITO account uses yet. */
export async function startSignupOtp(input: { channel: OtpChannel; destination: string }, meta: Meta) {
  const field = fieldOf(input.channel);
  const taken = await withoutTransaction({}, (tx) => tx.users.exists({ [field]: input.destination }));
  if (taken) {
    throw conflict(
      input.channel === "email"
        ? "An account with this email already exists. Sign in instead."
        : "An account with this mobile number already exists. Sign in instead.",
      { fieldErrors: { [field]: "Already on FITO" } },
    );
  }
  return issueOtp({ purpose: "signup", channel: input.channel, destination: input.destination, userId: null, ip: meta.ip });
}

/** Step 2: the code is right; returns the proof that POST /auth/signup or /auth/register carries. */
export async function confirmSignupOtp(input: { challengeId: string; code: string }) {
  const doc = await checkOtp(input.challengeId, input.code, { purpose: "signup" });
  return { proof: await issueProof(doc._id), channel: doc.channel };
}

/**
 * Inside the sign-up transaction: consumes the proofs for the contacts being
 * registered and returns the verified fields to store on the new user.
 * With `required`, every contact given must come with a proof, except a
 * phone number: FITO sends codes by email only, so phones aren't verified by code.
 */
export async function applySignupProofs(
  tx: Tx,
  input: { email: string | null; phone: string | null; emailProof?: string | null; phoneProof?: string | null },
  required: boolean,
): Promise<Pick<UserDoc, "emailVerifiedAt" | "phoneVerifiedAt" | "googleSub">> {
  const out: Pick<UserDoc, "emailVerifiedAt" | "phoneVerifiedAt" | "googleSub"> = { emailVerifiedAt: null, phoneVerifiedAt: null, googleSub: null };
  if (input.email && (required || input.emailProof)) {
    const doc = await consumeProof(tx, input.emailProof, { channel: "email", destination: input.email });
    out.emailVerifiedAt = doc.verifiedAt;
    out.googleSub = doc.googleSub ?? null;
  }
  return out;
}

/* ------------------------------------------------- verify own contacts */

export async function verificationStatus(userId: string) {
  const u = await withoutTransaction({ userId }, (tx) =>
    tx.users.findOne({ _id: userId }, { projection: { email: 1, phone: 1, emailVerifiedAt: 1, phoneVerifiedAt: 1, googleSub: 1 } }),
  );
  return {
    email: u?.email ?? null,
    phone: u?.phone ?? null,
    emailVerified: Boolean(u?.email && u.emailVerifiedAt),
    phoneVerified: Boolean(u?.phone && u.phoneVerifiedAt),
    google: Boolean(u?.googleSub),
  };
}

export async function startVerifyContact(session: SessionInfo, channel: OtpChannel, meta: Meta) {
  await rateLimit(`verify:user:${session.user.id}`, 10, 3600);
  const status = await verificationStatus(session.user.id);
  const destination = channel === "email" ? status.email : status.phone;
  if (!destination) throw badRequest(channel === "email" ? "Your account has no email to verify." : "Your account has no mobile number to verify.");
  if (channel === "email" ? status.emailVerified : status.phoneVerified) throw conflict("This is already verified.");
  return issueOtp({ purpose: "verify", channel, destination, userId: session.user.id, ip: meta.ip });
}

export async function confirmVerifyContact(session: SessionInfo, input: { challengeId: string; code: string }) {
  const doc = await checkOtp(input.challengeId, input.code, { purpose: "verify", userId: session.user.id });
  const field = fieldOf(doc.channel);
  const now = new Date();
  // Only if the account still has that email/phone.
  const r = await withScope({ userId: session.user.id }, (tx) =>
    tx.users.updateOne(
      { _id: session.user.id, [field]: doc.destination },
      { $set: { [doc.channel === "email" ? "emailVerifiedAt" : "phoneVerifiedAt"]: now, updatedAt: now } },
    ),
  );
  if (r.matchedCount === 0) throw badRequest("Your contact details changed. Ask for a new code.");
  logger.info("contact_verified", { userId: session.user.id, channel: doc.channel });
  return verificationStatus(session.user.id);
}

/* ----------------------------------------------------- forgot password */

/**
 * Sends a reset code to the account's email. The person can type their email
 * or their mobile number; either way the code goes to the email on the
 * account (FITO doesn't send SMS codes). For an email the answer is the same
 * whether or not an account exists (no account enumeration).
 */
export async function startPasswordReset(identifier: string, meta: Meta) {
  await rateLimit(`forgot:ip:${meta.ip}`, 20, 3600);
  const trimmed = identifier.trim();
  const isEmail = trimmed.includes("@");
  const typed = isEmail ? trimmed.toLowerCase() : normalizePhone(trimmed);
  if (!typed) {
    throw badRequest("Enter a valid email or mobile number.", { fieldErrors: { identifier: "Enter a valid email or mobile number" } });
  }
  const user = await withoutTransaction({}, (tx) =>
    tx.users.findOne(isEmail ? { email: typed } : { phone: typed }, { projection: { _id: 1, email: 1 } }),
  );
  if (isEmail) {
    return issueOtp({ purpose: "reset", channel: "email", destination: typed, userId: user?._id ?? null, ip: meta.ip, decoy: !user });
  }
  // A mobile number: send to that account's email. Sign-up already tells
  // people a number is taken, so saying none matches reveals nothing new.
  if (!user?.email) {
    throw badRequest("We couldn't find an account with an email for this mobile number. Try your email address, or ask your gym to add one.", {
      fieldErrors: { identifier: "No account email found for this number" },
    });
  }
  return issueOtp({ purpose: "reset", channel: "email", destination: user.email, userId: user._id, ip: meta.ip });
}

/** Checks the code, sets the new password, signs out every device and signs this one in. */
export async function completePasswordReset(input: { challengeId: string; code: string; password: string }, meta: Meta) {
  await rateLimit(`forgot-reset:ip:${meta.ip}`, 30, 3600);
  const doc = await checkOtp(input.challengeId, input.code, { purpose: "reset" });
  if (!doc.userId) throw badRequest("This code has expired. Ask for a new one.");
  const userId = doc.userId;
  const passwordHash = await hashPassword(input.password);
  const now = new Date();
  await withScope({ userId }, async (tx) => {
    const field = fieldOf(doc.channel);
    await tx.users.updateOne({ _id: userId }, { $set: { passwordHash, updatedAt: now } });
    // Receiving the code proves the person owns that email/phone.
    await tx.users.updateOne(
      { _id: userId, [field]: doc.destination },
      { $set: { [doc.channel === "email" ? "emailVerifiedAt" : "phoneVerifiedAt"]: now } },
    );
    await tx.sessions.deleteMany({ userId });
  });
  logger.info("password_reset_by_code", { userId, channel: doc.channel });
  const session = await createSession(userId, meta);
  return { ...session, userId };
}

export { maskDestination };
