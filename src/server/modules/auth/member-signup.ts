import "server-only";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { todayIn } from "@/shared/dates";
import type { memberSignupSchema } from "@/shared/schemas/auth";
import { hashPassword, randomToken } from "../../auth/crypto";
import { createSession, rateLimit, setActiveGym, type SessionInfo } from "../../auth/session";
import { escapeRegex, withScope } from "../../db/scope";
import { badRequest, conflict, notFound, uniqueViolation } from "../../errors";
import { logger } from "../../logger";
import { audit } from "../audit";
import { newMemberCode } from "../members/service";
import { notifyStaff } from "../notifications/service";
import { alreadyMemberMessage, currentMemberGym } from "./service";
import { applySignupProofs } from "./verification";

type Meta = { ip: string; userAgent: string | null };

/**
 * A person creates their own FITO account (no gym yet). They pick a gym next
 * with joinGym. Gym owners use registerGymOwner instead.
 */
export async function registerMember(
  input: z.output<typeof memberSignupSchema>,
  meta: Meta,
  opts: { requireVerification?: boolean } = {},
) {
  await rateLimit(`signup:ip:${meta.ip}`, 10, 3600);
  const userId = randomUUID();
  const passwordHash = await hashPassword(input.password);
  const now = new Date();
  try {
    await withScope({ userId }, async (tx) => {
      const verified = await applySignupProofs(tx, input, Boolean(opts.requireVerification));
      await tx.users.insertOne({
        _id: userId,
        fullName: input.fullName,
        phone: input.phone,
        email: input.email,
        passwordHash,
        ...verified,
        isPlatformAdmin: false,
        lastLoginAt: null,
        createdAt: now,
        updatedAt: now,
      });
    });
  } catch (err) {
    if (uniqueViolation(err)) throw conflict("An account with this mobile number or email already exists. Sign in instead.");
    throw err;
  }
  const session = await createSession(userId, meta);
  logger.info("member_signed_up", { userId });
  return { ...session, userId };
}

/**
 * Gyms open to app sign-ups, matching a name or city. `current` marks the gym
 * the person is already a member of (they can't join a second one).
 */
export async function searchJoinableGyms(session: SessionInfo, query: string | undefined) {
  const q = (query ?? "").trim();
  return withScope({ userId: session.user.id }, async (tx) => {
    const pattern = q ? new RegExp(escapeRegex(q), "i") : null;
    const found = await tx.gyms
      .find(
        {
          "settings.allowMemberSignup": { $ne: false },
          ...(pattern ? { $or: [{ name: pattern }, { city: pattern }] } : {}),
        },
        { projection: { name: 1, city: 1, state: 1 } },
      )
      .sort({ name: 1 })
      .limit(20)
      .toArray();
    const mine = await currentMemberGym(tx, session.user.id);
    return found.map((g) => ({ id: g._id, name: g.name, city: g.city, state: g.state, joined: mine?.gymId === g._id }));
  });
}

/** The gym this account is a member of, if any (members move gyms through Gym Transfer). */
export async function memberGymOf(session: SessionInfo) {
  return withScope({ userId: session.user.id }, (tx) => currentMemberGym(tx, session.user.id));
}

/**
 * Puts the person on a gym's register as a member (no membership yet; the
 * front desk sells one) and makes it their active gym.
 *
 * A member account belongs to one gym at a time: someone who is already a
 * member elsewhere is pointed to Gym Transfer instead.
 *
 * Without phone verification, an existing register entry with the same phone
 * number is never linked automatically: that would let anyone take over
 * someone else's membership, QR code and history. They're asked to get the
 * gym's invite link instead.
 */
export async function joinGym(session: SessionInfo, gymId: string) {
  await rateLimit(`join:user:${session.user.id}`, 10, 3600);
  const user = session.user;
  const result = await withScope({ userId: user.id, gymId }, async (tx) => {
    const gym = await tx.gyms.findOne({ _id: gymId });
    if (!gym || gym.settings?.allowMemberSignup === false) {
      throw notFound("This gym isn't taking sign-ups in the app. Ask the front desk for an invite link.");
    }
    const already = await tx.members.findOne({ userId: user.id }, { projection: { _id: 1 } });
    if (already) return { memberId: already._id, gymName: gym.name, created: false };

    const elsewhere = await currentMemberGym(tx, user.id, gymId);
    if (elsewhere) throw conflict(alreadyMemberMessage(elsewhere.gymName));

    if (user.phone && (await tx.members.exists({ phone: user.phone }))) {
      throw conflict(
        `${gym.name} already has your mobile number on its register. Ask the front desk to send your FITO invite link, so your membership and history stay with you.`,
      );
    }

    const now = new Date();
    const row = await tx.members.insertOne({
      userId: user.id,
      memberCode: await newMemberCode(tx, gymId),
      fullName: user.fullName,
      phone: user.phone,
      email: user.email,
      gender: null,
      dateOfBirth: null,
      address: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      joinedOn: todayIn(gym.timezone),
      status: "active",
      assignedTrainerId: null,
      notes: "Joined from the FITO app.",
      qrToken: randomToken(18),
      inviteTokenHash: null,
      inviteExpiresAt: null,
      fitnessGoal: null,
      experienceLevel: null,
      trainingDaysPerWeek: null,
      sessionMinutes: null,
      exercisePreferences: null,
      limitations: null,
      limitationTags: [],
      healthScreening: null,
      medicalClearanceRequired: false,
      medicalClearanceNote: null,
      batch: "any",
      deactivatedAt: null,
      createdAt: now,
      updatedAt: now,
    });

    // Let the front desk know someone is waiting for a membership.
    await notifyStaff(tx, gymId, ["owner", "manager", "receptionist"], {
      type: "member.self_join",
      title: `New member joined from the app: ${user.fullName}`,
      body: "They don't have a membership yet.",
      link: `/members/${row._id}`,
    });
    await audit(tx, { user, gym: { id: gymId } } as never, "member.self_join", "member", row._id);
    return { memberId: row._id, gymName: gym.name, created: true };
  });
  await setActiveGym(session, gymId);
  return { gymId, ...result };
}

/**
 * A member leaves their gym in the app (for example after moving away),
 * once they have no current, upcoming or frozen membership there. The gym
 * keeps its records (payments, attendance); the person's account is simply
 * no longer linked, so they can join another gym. With a running membership
 * they use Gym Transfer instead.
 */
export async function leaveGym(session: SessionInfo, gymId: string) {
  await withScope({ userId: session.user.id, gymId }, async (tx) => {
    const member = await tx.members.findOne({ userId: session.user.id });
    if (!member) throw notFound("You're not a member of this gym.");
    const today = todayIn((await tx.gyms.findOne({ _id: gymId }, { projection: { timezone: 1 } }))?.timezone ?? "Asia/Kolkata");
    const running = await tx.memberships.exists({ memberId: member._id, state: "active", endDate: { $gte: today } });
    if (running) {
      throw badRequest("You still have a membership here. To move gyms, request a Gym Transfer; to stop, ask the front desk.");
    }
    await tx.members.updateOne(
      { _id: member._id },
      { $set: { userId: null, updatedAt: new Date(), notes: [member.notes, `Left FITO app link on ${today}.`].filter(Boolean).join("\n") } },
    );
    await notifyStaff(tx, gymId, ["owner", "manager", "receptionist"], {
      type: "member.left",
      title: `${member.fullName} left the gym in the app`,
      body: "Their records stay with the gym.",
      link: `/members/${member._id}`,
    });
    await audit(tx, { user: session.user, gym: { id: gymId } } as never, "member.leave", "member", member._id);
  });
}
