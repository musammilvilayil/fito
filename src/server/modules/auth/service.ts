import "server-only";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { normalizePhone } from "@/shared/phone";
import type { acceptInviteSchema, changePasswordSchema, registerSchema } from "@/shared/schemas/auth";
import { initials, slugify } from "@/shared/text";
import { dummyPasswordHash, hashPassword, hashToken, randomToken, verifyPassword } from "../../auth/crypto";
import { createSession, rateLimit, type SessionInfo } from "../../auth/session";
import { withoutTransaction, withScope, type Tx } from "../../db/scope";
import { env } from "../../env";
import { badRequest, conflict, forbidden, notFound, unauthorized, uniqueViolation } from "../../errors";
import { logger } from "../../logger";
import { applySignupProofs } from "./verification";

type Meta = { ip: string; userAgent: string | null };

const INVALID_LOGIN = "Incorrect email/phone or password.";

function parseIdentifier(identifier: string): { email: string | null; phone: string | null } {
  const trimmed = identifier.trim();
  if (trimmed.includes("@")) return { email: trimmed.toLowerCase(), phone: null };
  return { email: null, phone: normalizePhone(trimmed) };
}

/** Checks an email/phone and password; returns the user id or throws 401. */
export async function verifyCredentials(identifier: string, password: string): Promise<string> {
  const { email, phone } = parseIdentifier(identifier);
  let row: { _id: string; passwordHash: string | null } | null = null;
  if (email || phone) {
    row = await withoutTransaction({}, (tx) =>
      tx.users.findOne(email ? { email } : { phone }, { projection: { passwordHash: 1 } }),
    );
  }
  // Always run a hash comparison so response time doesn't reveal unknown accounts.
  const ok = await verifyPassword(password, row?.passwordHash ?? (await dummyPasswordHash()));
  if (!row || !row.passwordHash || !ok) throw unauthorized(INVALID_LOGIN);
  return row._id;
}

export async function login(input: { identifier: string; password: string }, meta: Meta) {
  const { email, phone } = parseIdentifier(input.identifier);
  await rateLimit(`login:ip:${meta.ip}`, 50, 900);
  await rateLimit(`login:id:${email ?? phone ?? input.identifier.toLowerCase()}`, 10, 900);
  const userId = await verifyCredentials(input.identifier, input.password);
  const session = await createSession(userId, meta);
  logger.info("login", { userId });
  return { ...session, userId };
}

function contactConflictMessage(constraint: string) {
  if (constraint.includes("email")) return "An account with this email already exists. Sign in instead.";
  if (constraint.includes("phone")) return "An account with this phone number already exists. Sign in instead.";
  return "An account with these details already exists.";
}

export function newGymDefaults() {
  return {
    expiringSoonDays: 7,
    sessionMinutes: 90,
    aiMonthlyLimit: env().AI_MONTHLY_LIMIT_DEFAULT,
    crowdCapacity: 40,
    crowdAlertPercent: 90,
    allowMemberSignup: true,
    acceptTransfers: true,
  };
}

/** New gym owner: creates the account, the gym and the owner staff record together. */
export async function registerGymOwner(
  input: z.output<typeof registerSchema>,
  meta: Meta,
  opts: { requireVerification?: boolean } = {},
) {
  await rateLimit(`register:ip:${meta.ip}`, 10, 3600);
  const requiredCode = env().SIGNUP_ACCESS_CODE;
  if (requiredCode && input.accessCode?.trim() !== requiredCode) {
    throw forbidden("That access code isn't valid. Contact FITO to get one.");
  }

  const userId = randomUUID();
  const gymId = randomUUID();
  const passwordHash = await hashPassword(input.password);
  const slug = `${slugify(input.gymName) || "gym"}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
  const now = new Date();

  try {
    await withScope({ userId, gymId }, async (tx) => {
      const verified = await applySignupProofs(tx, input, Boolean(opts.requireVerification));
      await tx.users.insertOne({
        _id: userId,
        fullName: input.fullName,
        email: input.email,
        phone: input.phone,
        passwordHash,
        ...verified,
        isPlatformAdmin: false,
        lastLoginAt: null,
        createdAt: now,
        updatedAt: now,
      });
      await tx.gyms.insertOne({
        _id: gymId,
        name: input.gymName,
        slug,
        city: input.city,
        state: "Kerala",
        phone: input.phone,
        email: input.email,
        addressLine: null,
        pincode: null,
        gstin: null,
        timezone: "Asia/Kolkata",
        receiptPrefix: initials(input.gymName),
        entranceToken: randomToken(24),
        exitToken: randomToken(24),
        settings: newGymDefaults(),
        createdAt: now,
        updatedAt: now,
      });
      await tx.gymStaff.insertOne({
        userId,
        role: "owner",
        status: "active",
        fullName: input.fullName,
        email: input.email,
        phone: input.phone,
        specializations: [],
        bio: null,
        inviteTokenHash: null,
        inviteExpiresAt: null,
        createdAt: now,
        updatedAt: now,
      });
    });
  } catch (err) {
    const constraint = uniqueViolation(err);
    if (constraint) throw conflict(contactConflictMessage(constraint));
    throw err;
  }

  const session = await createSession(userId, { ...meta, activeGymId: gymId, workspace: "gym" });
  logger.info("gym_registered", { gymId, userId });
  return { ...session, userId, gymId };
}

export type InviteInfo = {
  kind: "staff" | "member";
  recordId: string;
  gymId: string;
  gymName: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  role: string;
  expired: boolean;
  accepted: boolean;
};

/** Invite links for staff and members (looked up before anyone is signed in, so unscoped). */
async function findInvite(tx: Tx, tokenHash: string): Promise<InviteInfo | null> {
  const staff = await tx.unscoped("gymStaff").findOne({ inviteTokenHash: tokenHash, status: { $ne: "disabled" } });
  const member = staff ? null : await tx.unscoped("members").findOne({ inviteTokenHash: tokenHash });
  const rec = staff ?? member;
  if (!rec) return null;
  const gym = await tx.gyms.findOne({ _id: rec.gymId }, { projection: { name: 1 } });
  if (!gym) return null;
  const expiresAt = rec.inviteExpiresAt;
  return {
    kind: staff ? "staff" : "member",
    recordId: rec._id,
    gymId: rec.gymId,
    gymName: gym.name,
    fullName: rec.fullName,
    email: rec.email,
    phone: rec.phone,
    role: staff ? staff.role : "member",
    expired: !expiresAt || expiresAt.getTime() < Date.now(),
    accepted: Boolean(rec.userId),
  };
}

export async function lookupInvite(token: string): Promise<InviteInfo | null> {
  if (!token || token.length < 20) return null;
  return withoutTransaction({}, (tx) => findInvite(tx, hashToken(token)));
}

/**
 * The gym a member account already belongs to, if any. A member account is
 * in one gym at a time: moving goes through Gym Transfer.
 */
export async function currentMemberGym(tx: Tx, userId: string, exceptGymId?: string) {
  const m = await tx.unscoped("members").findOne({
    userId,
    transferredOutAt: null,
    ...(exceptGymId ? { gymId: { $ne: exceptGymId } } : {}),
  });
  if (!m) return null;
  const gym = await tx.gyms.findOne({ _id: m.gymId }, { projection: { name: 1 } });
  return { memberId: m._id, gymId: m.gymId, gymName: gym?.name ?? "another gym" };
}

export function alreadyMemberMessage(gymName: string) {
  return `Your FITO account is a member of ${gymName}. To move gyms, request a Gym Transfer from your profile (or leave ${gymName} first if your membership there has ended).`;
}

/**
 * Accepts a staff or member invite. Signed-in users link their existing
 * account; otherwise a new account is created from the invite details.
 */
export async function acceptInvite(
  input: z.output<typeof acceptInviteSchema>,
  session: SessionInfo | null,
  meta: Meta,
): Promise<{ userId: string; gymId: string; token?: string; expiresAt?: Date }> {
  await rateLimit(`invite:ip:${meta.ip}`, 30, 3600);
  const invite = await lookupInvite(input.token);
  if (!invite) throw notFound("This invite link is not valid. Ask your gym for a new one.");
  if (invite.accepted) throw conflict("This invite has already been used. Sign in instead.");
  if (invite.expired) throw badRequest("This invite link has expired. Ask your gym for a new one.");

  let userId: string;
  let created = false;
  if (session) {
    userId = session.user.id;
  } else {
    if (!input.password) throw badRequest("Choose a password to create your account.");
    if (!invite.email && !invite.phone) throw badRequest("This invite has no email or phone. Ask your gym to update it.");
    userId = randomUUID();
    created = true;
  }

  const tokenHash = hashToken(input.token);
  const passwordHash = created ? await hashPassword(input.password!) : null;
  try {
    await withScope({ userId, gymId: invite.gymId }, async (tx) => {
      const now = new Date();
      if (created) {
        await tx.users.insertOne({
          _id: userId,
          fullName: input.fullName?.trim() || invite.fullName,
          email: invite.email,
          phone: invite.phone,
          passwordHash,
          isPlatformAdmin: false,
          lastLoginAt: null,
          createdAt: now,
          updatedAt: now,
        });
      }
      if (invite.kind === "staff") {
        const r = await tx.gymStaff.updateOne(
          { _id: invite.recordId, inviteTokenHash: tokenHash, userId: null },
          { $set: { userId, status: "active", inviteTokenHash: null, inviteExpiresAt: null, updatedAt: now } },
        );
        if (r.modifiedCount === 0) throw conflict("This invite has already been used.");
      } else {
        if (!created) {
          const elsewhere = await currentMemberGym(tx, userId, invite.gymId);
          if (elsewhere) throw conflict(alreadyMemberMessage(elsewhere.gymName));
        }
        const r = await tx.members.updateOne(
          { _id: invite.recordId, inviteTokenHash: tokenHash, userId: null },
          { $set: { userId, inviteTokenHash: null, inviteExpiresAt: null, updatedAt: now } },
        );
        if (r.modifiedCount === 0) throw conflict("This invite has already been used.");
      }
    });
  } catch (err) {
    const constraint = uniqueViolation(err);
    if (constraint?.startsWith("users_")) {
      throw conflict("You already have a FITO account with these details. Sign in first, then open this invite link again.");
    }
    if (constraint) throw conflict("Your account is already linked to this gym.");
    throw err;
  }

  if (session) return { userId, gymId: invite.gymId };
  const newSession = await createSession(userId, { ...meta, activeGymId: invite.gymId, workspace: "gym" });
  return { userId, gymId: invite.gymId, ...newSession };
}

/** Password reset links created by gym staff: sets the password and signs the person out everywhere. */
export async function resetPassword(token: string, password: string, meta: Meta) {
  await rateLimit(`reset:ip:${meta.ip}`, 20, 3600);
  const passwordHash = await hashPassword(password);
  const userId = await withScope({}, async (tx) => {
    const now = new Date();
    const t = await tx
      .unscoped("passwordResetTokens")
      .findOneAndUpdate({ tokenHash: hashToken(token), usedAt: null, expiresAt: { $gt: now } }, { $set: { usedAt: now } });
    if (!t) return null;
    await tx.users.updateOne({ _id: t.userId }, { $set: { passwordHash, updatedAt: now } });
    await tx.sessions.deleteMany({ userId: t.userId });
    return t.userId;
  });
  if (!userId) throw badRequest("This reset link is invalid or has expired. Ask your gym for a new one.");
  return { userId };
}

export async function changePassword(session: SessionInfo, input: z.output<typeof changePasswordSchema>) {
  await withScope({ userId: session.user.id }, async (tx) => {
    const user = await tx.users.findOne({ _id: session.user.id }, { projection: { passwordHash: 1 } });
    if (!user || !(await verifyPassword(input.currentPassword, user.passwordHash))) {
      throw badRequest("Your current password is incorrect.", { fieldErrors: { currentPassword: "Incorrect password" } });
    }
    await tx.users.updateOne({ _id: session.user.id }, { $set: { passwordHash: await hashPassword(input.newPassword), updatedAt: new Date() } });
  });
}
