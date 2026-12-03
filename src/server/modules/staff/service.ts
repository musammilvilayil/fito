import "server-only";
import type { z } from "zod";
import type { StaffRole } from "@/shared/permissions";
import type { staffInviteSchema, staffUpdateSchema } from "@/shared/schemas/gym";
import { hashToken, randomToken } from "../../auth/crypto";
import { requirePermission, type GymContext } from "../../auth/context";
import type { Tx } from "../../db/scope";
import type { GymStaffDoc } from "../../db/types";
import { env } from "../../env";
import { badRequest, conflict, forbidden, notFound } from "../../errors";
import { audit } from "../audit";

export const INVITE_TTL_DAYS = 7;
const RESET_TTL_HOURS = 48;

export function inviteUrl(token: string) {
  return new URL(`/invite/${token}`, env().APP_URL).toString();
}

export function newInvite() {
  const token = randomToken();
  return {
    token,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000),
  };
}

/** Managers can't create or change owners/managers; only owners can. */
function assertCanManageRole(ctx: GymContext, role: StaffRole) {
  if ((role === "owner" || role === "manager") && ctx.role !== "owner") {
    throw forbidden("Only the gym owner can manage owners and managers.");
  }
}

export async function listStaff(tx: Tx, ctx: GymContext) {
  const rows = await tx.gymStaff.find({}).toArray();
  const counts = await tx.members
    .aggregate<{ _id: string; n: number }>([
      { $match: { status: "active", assignedTrainerId: { $ne: null } } },
      { $group: { _id: "$assignedTrainerId", n: { $sum: 1 } } },
    ])
    .toArray();
  const byTrainer = new Map(counts.map((c) => [c._id, c.n]));
  return rows
    .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.fullName.localeCompare(b.fullName))
    .map((r) => ({
      id: r._id,
      fullName: r.fullName,
      email: r.email,
      phone: r.phone,
      role: r.role,
      status: r.status,
      specializations: r.specializations,
      bio: r.bio,
      userId: r.userId,
      inviteExpiresAt: r.inviteExpiresAt,
      createdAt: r.createdAt,
      assignedMembers: byTrainer.get(r._id) ?? 0,
    }));
}

// Same order as the old Postgres enum.
const ROLE_ORDER: StaffRole[] = ["owner", "manager", "trainer", "receptionist"];

export async function listTrainers(tx: Tx, ctx: GymContext) {
  const rows = await tx.gymStaff
    .find({ status: { $ne: "disabled" }, role: { $in: ["trainer", "owner", "manager"] } }, { projection: { fullName: 1, specializations: 1 } })
    .sort({ fullName: 1 })
    .toArray();
  return rows.map((r) => ({ id: r._id, fullName: r.fullName, specializations: r.specializations }));
}

export async function inviteStaff(tx: Tx, ctx: GymContext, input: z.output<typeof staffInviteSchema>) {
  requirePermission(ctx, "staff.manage");
  assertCanManageRole(ctx, input.role);
  const invite = newInvite();
  const now = new Date();
  const row = await tx.gymStaff.insertOne({
    userId: null,
    fullName: input.fullName,
    email: input.email,
    phone: input.phone,
    role: input.role,
    status: "invited",
    specializations: input.specializations,
    bio: null,
    inviteTokenHash: invite.tokenHash,
    inviteExpiresAt: invite.expiresAt,
    createdAt: now,
    updatedAt: now,
  });
  await audit(tx, ctx, "staff.invite", "gym_staff", row._id, { role: input.role });
  return { id: row._id, inviteUrl: inviteUrl(invite.token), expiresAt: invite.expiresAt };
}

async function getStaff(tx: Tx, ctx: GymContext, staffId: string) {
  const row = await tx.gymStaff.byId(staffId);
  if (!row) throw notFound("Staff member not found.");
  return row;
}

async function activeOwnerCount(tx: Tx) {
  return tx.gymStaff.countDocuments({ role: "owner", status: "active" });
}

export async function updateStaff(tx: Tx, ctx: GymContext, staffId: string, input: z.output<typeof staffUpdateSchema>) {
  requirePermission(ctx, "staff.manage");
  const current = await getStaff(tx, ctx, staffId);
  assertCanManageRole(ctx, current.role);
  if (input.role) assertCanManageRole(ctx, input.role);

  const losingOwner =
    current.role === "owner" &&
    current.status === "active" &&
    ((input.role && input.role !== "owner") || input.status === "disabled");
  if (losingOwner && (await activeOwnerCount(tx)) <= 1) {
    throw badRequest("A gym needs at least one active owner. Make someone else an owner first.");
  }
  if (input.status === "active" && current.status === "invited") {
    throw badRequest("This person hasn't accepted their invite yet.");
  }

  const patch: Partial<GymStaffDoc> = { updatedAt: new Date() };
  if (input.fullName !== undefined) patch.fullName = input.fullName;
  if (input.email !== undefined) patch.email = input.email;
  if (input.phone !== undefined) patch.phone = input.phone;
  if (input.role !== undefined) patch.role = input.role;
  if (input.status !== undefined) patch.status = input.status;
  if (input.specializations !== undefined) patch.specializations = input.specializations;
  if (input.bio !== undefined) patch.bio = input.bio;

  const row = await tx.gymStaff.findOneAndUpdate({ _id: staffId }, { $set: patch });
  await audit(tx, ctx, "staff.update", "gym_staff", staffId, {
    role: input.role,
    status: input.status,
  });
  const { _id, ...rest } = row!;
  return { id: _id, ...rest };
}

export async function regenerateStaffInvite(tx: Tx, ctx: GymContext, staffId: string) {
  requirePermission(ctx, "staff.manage");
  const current = await getStaff(tx, ctx, staffId);
  assertCanManageRole(ctx, current.role);
  if (current.userId) throw conflict("This person has already joined.");
  const invite = newInvite();
  await tx.gymStaff.updateOne(
    { _id: staffId },
    { $set: { inviteTokenHash: invite.tokenHash, inviteExpiresAt: invite.expiresAt, status: "invited", updatedAt: new Date() } },
  );
  await audit(tx, ctx, "staff.invite_regenerate", "gym_staff", staffId);
  return { inviteUrl: inviteUrl(invite.token), expiresAt: invite.expiresAt };
}

/**
 * Creates a one-time password reset link for a staff member's or member's
 * account. Staff share it themselves (e.g. on WhatsApp) — no email/SMS needed.
 */
export async function createPasswordResetLink(
  tx: Tx,
  ctx: GymContext,
  target: { kind: "staff" | "member"; id: string },
) {
  let userId: string | null = null;
  if (target.kind === "staff") {
    requirePermission(ctx, "staff.manage");
    const staff = await getStaff(tx, ctx, target.id);
    assertCanManageRole(ctx, staff.role);
    userId = staff.userId;
  } else {
    requirePermission(ctx, "members.manage");
    const m = await tx.members.findOne({ _id: target.id }, { projection: { userId: 1 } });
    if (!m) throw notFound("Member not found.");
    userId = m.userId;
  }
  if (!userId) throw badRequest("This person hasn't created an account yet. Share their invite link instead.");
  if (userId === ctx.user.id) throw badRequest("Use 'Change password' in your account settings instead.");

  const token = randomToken();
  await tx.passwordResetTokens.insertOne({
    userId,
    usedAt: null,
    createdAt: new Date(),
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + RESET_TTL_HOURS * 3_600_000),
    createdByUserId: ctx.user.id,
  });
  await audit(tx, ctx, "auth.reset_link", target.kind === "staff" ? "gym_staff" : "member", target.id);
  return { url: new URL(`/reset/${token}`, env().APP_URL).toString(), expiresInHours: RESET_TTL_HOURS };
}
