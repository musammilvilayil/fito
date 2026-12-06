import "server-only";
import { randomInt, timingSafeEqual } from "node:crypto";
import { hashToken, randomToken } from "../../auth/crypto";
import { rateLimit } from "../../auth/session";
import { withoutTransaction, type Tx } from "../../db/scope";
import type { OtpCodeDoc } from "../../db/types";
import { env } from "../../env";
import { badRequest, tooManyRequests } from "../../errors";
import { deliverOtp, OTP_MINUTES, type OtpChannel, type OtpPurpose } from "./otp-delivery";

export const OTP_LENGTH = 6;
const MAX_ATTEMPTS = 5;
/** Seconds before another code can be sent to the same destination. */
export const RESEND_SECONDS = 45;
/** How long a verified code's proof can be used to finish sign-up or a reset. */
const PROOF_MINUTES = 30;

export function newCode(): string {
  if (env().OTP_DELIVERY === "fake") return "0".repeat(OTP_LENGTH);
  return String(randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, "0");
}

/** Codes are hashed with the challenge id, so equal codes never share a hash. */
export function hashCode(challengeId: string, code: string) {
  return hashToken(`${challengeId}:${code}`);
}

function sameHash(a: string, b: string) {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && timingSafeEqual(x, y);
}

/** "you@example.com" → "yo•••@example.com"; "+919847012345" → "+91 ••••• •2345". */
export function maskDestination(channel: OtpChannel, destination: string) {
  if (channel === "email") {
    const [user = "", domain = ""] = destination.split("@");
    return `${user.slice(0, 2)}${"•".repeat(Math.max(1, Math.min(5, user.length - 2)))}@${domain}`;
  }
  const last = destination.slice(-4);
  return destination.startsWith("+91") ? `+91 ••••• •${last}` : `••••••${last}`;
}

export type OtpChallenge = { challengeId: string; channel: OtpChannel; sentTo: string; expiresInSeconds: number; resendInSeconds: number };

/**
 * Creates a code and sends it. `userId` null with purpose "reset" makes a
 * decoy (nothing is sent and no code will ever match), so the reply never
 * reveals whether an account exists.
 */
export async function issueOtp(input: {
  purpose: OtpPurpose;
  channel: OtpChannel;
  destination: string;
  userId: string | null;
  ip: string;
  decoy?: boolean;
}): Promise<OtpChallenge> {
  const { purpose, channel, destination } = input;
  await rateLimit(`otp:ip:${input.ip}`, 30, 3600);
  await rateLimit(`otp:dest:${destination}`, 6, 3600);

  const now = new Date();
  const recent = await withoutTransaction({}, (tx) =>
    tx.otpCodes.findOne({ destination, purpose, createdAt: { $gt: new Date(now.getTime() - RESEND_SECONDS * 1000) } }),
  );
  if (recent) {
    const wait = Math.ceil((recent.createdAt.getTime() + RESEND_SECONDS * 1000 - now.getTime()) / 1000);
    throw tooManyRequests(`A code was just sent. You can ask for another in ${wait} seconds.`);
  }

  const code = newCode();
  const challengeId = randomToken(18);
  await withoutTransaction({}, (tx) =>
    tx.otpCodes.insertOne({
      _id: challengeId,
      purpose,
      channel,
      destination,
      userId: input.userId,
      // A decoy stores a hash no code can produce.
      codeHash: input.decoy ? hashToken(randomToken()) : hashCode(challengeId, code),
      attempts: 0,
      expiresAt: new Date(now.getTime() + OTP_MINUTES * 60_000),
      verifiedAt: null,
      proofHash: null,
      consumedAt: null,
      createdAt: now,
    }),
  );
  if (!input.decoy) await deliverOtp(channel, destination, code, purpose);
  return {
    challengeId,
    channel,
    sentTo: maskDestination(channel, destination),
    expiresInSeconds: OTP_MINUTES * 60,
    resendInSeconds: RESEND_SECONDS,
  };
}

const WRONG = "That code isn't right. Check the latest message and try again.";

/**
 * Checks a code. Returns the challenge once it matches; wrong codes count
 * towards the attempt limit. The code can only be used once.
 */
export async function checkOtp(
  challengeId: string,
  code: string,
  expect: { purpose: OtpPurpose | OtpPurpose[]; userId?: string | null },
): Promise<OtpCodeDoc> {
  const purposes = Array.isArray(expect.purpose) ? expect.purpose : [expect.purpose];
  const now = new Date();
  const doc = await withoutTransaction({}, (tx) => tx.otpCodes.findOne({ _id: challengeId }));
  if (!doc || !purposes.includes(doc.purpose as OtpPurpose) || (expect.userId !== undefined && doc.userId !== expect.userId)) {
    throw badRequest("This code has expired. Ask for a new one.", { fieldErrors: { code: "Ask for a new code" } });
  }
  if (doc.verifiedAt || doc.expiresAt <= now) {
    throw badRequest("This code has expired. Ask for a new one.", { fieldErrors: { code: "Ask for a new code" } });
  }
  if (doc.attempts >= MAX_ATTEMPTS) {
    throw tooManyRequests("Too many wrong codes. Ask for a new one.");
  }
  if (!/^\d+$/.test(code) || !sameHash(doc.codeHash, hashCode(challengeId, code))) {
    await withoutTransaction({}, (tx) => tx.otpCodes.updateOne({ _id: challengeId }, { $inc: { attempts: 1 } }));
    const left = MAX_ATTEMPTS - doc.attempts - 1;
    throw badRequest(left > 0 ? WRONG : "Too many wrong codes. Ask for a new one.", { fieldErrors: { code: left > 0 ? "Incorrect code" : "Ask for a new code" } });
  }
  // Mark it used in one atomic step, so the same code can't be used twice in parallel.
  const claimed = await withoutTransaction({}, (tx) =>
    tx.otpCodes.findOneAndUpdate({ _id: challengeId, verifiedAt: null }, { $set: { verifiedAt: now } }),
  );
  if (!claimed) throw badRequest("This code has already been used. Ask for a new one.", { fieldErrors: { code: "Ask for a new code" } });
  return { ...claimed, verifiedAt: now };
}

/** After a correct sign-up code: a single-use proof the sign-up request carries. */
export async function issueProof(challengeId: string): Promise<string> {
  const proof = randomToken();
  await withoutTransaction({}, (tx) => tx.otpCodes.updateOne({ _id: challengeId }, { $set: { proofHash: hashToken(proof) } }));
  return proof;
}

/**
 * Consumes a proof inside the sign-up transaction. Throws when it doesn't
 * match the email/phone being registered, is too old or was used already.
 */
export async function consumeProof(
  tx: Tx,
  proof: string | null | undefined,
  expect: { channel: OtpChannel; destination: string },
): Promise<OtpCodeDoc> {
  const field = expect.channel === "email" ? "email" : "phone";
  const label = expect.channel === "email" ? "email" : "mobile number";
  const fail = () => badRequest(`Verify your ${label} with the code we send before creating the account.`, { fieldErrors: { [field]: `Verify your ${label}` } });
  if (!proof) throw fail();
  const now = new Date();
  const doc = await tx.otpCodes.findOneAndUpdate(
    {
      proofHash: hashToken(proof),
      consumedAt: null,
      channel: expect.channel,
      destination: expect.destination,
      purpose: { $in: ["signup", "google"] },
      verifiedAt: { $gt: new Date(now.getTime() - PROOF_MINUTES * 60_000) },
    },
    { $set: { consumedAt: now } },
  );
  if (!doc) throw fail();
  return doc;
}
