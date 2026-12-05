import "server-only";
import { hasPermission, requirePermission, type GymContext } from "../../auth/context";
import { hashToken, randomToken } from "../../auth/crypto";
import { rateLimit } from "../../auth/session";
import { withScope, type Tx } from "../../db/scope";
import { badRequest, conflict, notFound } from "../../errors";
import { audit } from "../audit";
import { alreadyMemberMessage, currentMemberGym } from "../auth/service";
import { createMember } from "./service";

/**
 * "Add me to your gym" QR.
 *
 * Someone who already has a FITO account (and no gym) shows a QR on their
 * phone; gym staff scan it at the desk and either link it to the member
 * record they already have or add them as a new member. Staff see the person
 * in front of them, which is what makes linking an existing record safe
 * (unlike matching a self-typed phone number).
 *
 * The code is random, stored only as a hash, valid for 10 minutes and used
 * once.
 */
export const ACCOUNT_CODE_PREFIX = "FITO-ADD:";
const CODE_TTL_MS = 10 * 60_000;

export async function issueAccountCode(userId: string) {
  await rateLimit(`account-code:${userId}`, 60, 3600);
  const token = randomToken(18);
  const expiresAt = new Date(Date.now() + CODE_TTL_MS);
  await withScope({ userId }, (tx) =>
    tx.users.updateOne({ _id: userId }, { $set: { linkCodeHash: hashToken(token), linkCodeExpiresAt: expiresAt, updatedAt: new Date() } }),
  );
  return { code: `${ACCOUNT_CODE_PREFIX}${token}`, expiresAt };
}

function tokenOf(code: string) {
  const c = code.trim();
  const token = c.startsWith(ACCOUNT_CODE_PREFIX) ? c.slice(ACCOUNT_CODE_PREFIX.length) : c;
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) throw badRequest("That isn't a FITO account QR. Ask them to open FITO and show “Add me to a gym”.");
  return token;
}

async function userForCode(tx: Tx, code: string) {
  const user = await tx.users.findOne({ linkCodeHash: hashToken(tokenOf(code)) });
  if (!user) throw notFound("This QR isn't valid any more. Ask them to refresh it on their phone.");
  if (!user.linkCodeExpiresAt || user.linkCodeExpiresAt < new Date()) throw badRequest("This QR has expired. Ask them to refresh it on their phone.");
  return user;
}

function canLink(ctx: GymContext) {
  if (!hasPermission(ctx, "members.manage")) requirePermission(ctx, "members.add");
}

/** What staff see after scanning: who it is, and register entries that may be them. */
export async function lookupAccountCode(tx: Tx, ctx: GymContext, code: string) {
  canLink(ctx);
  await rateLimit(`account-code-scan:${ctx.user.id}`, 60, 600);
  const user = await userForCode(tx, code);
  const here = await tx.members.findOne({ userId: user._id }, { projection: { _id: 1, fullName: 1 } });
  if (here) return { person: summary(user), alreadyMemberId: here._id, matches: [] };
  const elsewhere = await currentMemberGym(tx, user._id, ctx.gym.id);
  if (elsewhere) throw conflict(`${user.fullName} is a member of ${elsewhere.gymName}. They can move here with a Gym Transfer from their profile.`);
  const or = [user.phone ? { phone: user.phone } : null, user.email ? { email: user.email } : null].filter(Boolean) as object[];
  const matches = or.length
    ? await tx.members
        .find({ userId: null, transferredOutAt: null, $or: or }, { projection: { fullName: 1, memberCode: 1, phone: 1, email: 1 } })
        .limit(5)
        .toArray()
    : [];
  return {
    person: summary(user),
    alreadyMemberId: null,
    matches: matches.map((m) => ({ id: m._id, fullName: m.fullName, memberCode: m.memberCode, phone: m.phone, email: m.email })),
  };
}

/**
 * Links the scanned account to an existing register entry (memberId), or
 * adds them as a new member. The code is spent either way.
 */
export async function linkAccountCode(tx: Tx, ctx: GymContext, input: { code: string; memberId: string | null }) {
  canLink(ctx);
  const user = await userForCode(tx, input.code);
  if (await tx.members.exists({ userId: user._id })) throw conflict(`${user.fullName} is already a member here.`);
  const elsewhere = await currentMemberGym(tx, user._id, ctx.gym.id);
  if (elsewhere) throw conflict(alreadyMemberMessage(elsewhere.gymName));

  let memberId: string;
  if (input.memberId) {
    requirePermission(ctx, "members.manage");
    const r = await tx.members.updateOne(
      { _id: input.memberId, userId: null, transferredOutAt: null },
      { $set: { userId: user._id, inviteTokenHash: null, inviteExpiresAt: null, updatedAt: new Date() } },
    );
    if (r.matchedCount === 0) throw conflict("That member is already linked to a FITO account.");
    memberId = input.memberId;
  } else {
    const created = await createMember(tx, ctx, { fullName: user.fullName, phone: user.phone, email: user.email } as Parameters<typeof createMember>[2]);
    if (!created) throw conflict("Couldn't add this member.");
    await tx.members.updateOne({ _id: created.id }, { $set: { userId: user._id, inviteTokenHash: null, inviteExpiresAt: null, notes: "Added by scanning their FITO QR." } });
    memberId = created.id;
  }
  await tx.users.updateOne({ _id: user._id }, { $set: { linkCodeHash: null, linkCodeExpiresAt: null } });
  await audit(tx, ctx, "member.link_account", "member", memberId);
  return { memberId, created: !input.memberId };
}

function summary(u: { fullName: string; phone: string | null; email: string | null }) {
  return { fullName: u.fullName, phone: u.phone, email: u.email };
}
