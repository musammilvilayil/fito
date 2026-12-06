import "server-only";
import type { z } from "zod";
import type { Batch } from "@/shared/batches";
import { todayIn } from "@/shared/dates";
import type { MemberStanding } from "@/shared/membership";
import type { MemberListQuery, memberCreateSchema, memberUpdateSchema } from "@/shared/schemas/member";
import { hasPermission, requirePermission, type GymContext } from "../../auth/context";
import { randomToken } from "../../auth/crypto";
import { escapeRegex, type Tx } from "../../db/scope";
import type { MemberDoc } from "../../db/types";
import { badRequest, conflict, forbidden, notFound, uniqueViolation } from "../../errors";
import { audit } from "../audit";
import { nextCounter } from "../counters";
import { inviteUrl, newInvite } from "../staff/service";
import { currentMemberships, standingOf, type CurrentMembership } from "./standing";

export function gymToday(ctx: GymContext) {
  return todayIn(ctx.gym.timezone);
}

export function soonDays(ctx: GymContext) {
  return ctx.gym.settings.expiringSoonDays ?? 7;
}

const NO_ONE = "00000000-0000-0000-0000-000000000000";

/** Trainers see only members assigned to them; staff with members.view_all see everyone. */
export function visibilityFilter(ctx: GymContext): Record<string, unknown> {
  if (hasPermission(ctx, "members.view_all")) return {};
  if (ctx.staffId && hasPermission(ctx, "workouts.manage")) return { assignedTrainerId: ctx.staffId };
  return { _id: NO_ONE };
}

export function assertCanViewMembers(ctx: GymContext) {
  if (!hasPermission(ctx, "members.view_all") && !hasPermission(ctx, "workouts.manage")) throw forbidden();
}

/** Search on name, member code, email and (for digit-only queries) phone. */
export function memberSearchFilter(q: string): Record<string, unknown> {
  const like = new RegExp(escapeRegex(q), "i");
  // Only treat the search as a phone number when it is all digits/spaces/+,
  // so "M0001" matches the member code and not every phone containing 0001.
  const looksLikePhone = /^[\d\s+()-]+$/.test(q);
  const digits = looksLikePhone ? q.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "") : "";
  const or: Record<string, unknown>[] = [{ fullName: like }, { memberCode: like }, { email: like }];
  if (digits.length >= 3) or.push({ phone: new RegExp(escapeRegex(digits)) });
  return { $or: or };
}

export type MemberListItem = {
  id: string;
  memberCode: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  status: "active" | "inactive";
  joinedOn: string;
  batch: Batch;
  hasAccount: boolean;
  trainerId: string | null;
  trainerName: string | null;
  planName: string | null;
  validUntil: string | null;
  standing: MemberStanding;
};

async function trainerNames(tx: Tx, ids: (string | null)[]) {
  const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (unique.length === 0) return new Map<string, string>();
  const rows = await tx.gymStaff.find({ _id: { $in: unique } }, { projection: { fullName: 1 } }).toArray();
  return new Map(rows.map((r) => [r._id, r.fullName]));
}

/** Members with their standing, for lists and dashboards. */
export async function membersWithStanding(tx: Tx, ctx: GymContext, filter: Record<string, unknown>, sort: Record<string, 1 | -1> = { fullName: 1 }) {
  const today = gymToday(ctx);
  const rows = await tx.members
    .find(
      { ...visibilityFilter(ctx), ...filter },
      {
        projection: {
          memberCode: 1, fullName: 1, phone: 1, email: 1, status: 1, joinedOn: 1, batch: 1, userId: 1, assignedTrainerId: 1, createdAt: 1,
        },
      },
    )
    .sort(sort)
    .toArray();
  const current = await currentMemberships(tx, rows.map((r) => r._id), today);
  const soon = soonDays(ctx);
  return rows.map((m) => {
    const cm = current.get(m._id) ?? null;
    return { member: m, cm, standing: standingOf(m.status, cm, today, soon) };
  });
}

export async function listMembers(tx: Tx, ctx: GymContext, query: MemberListQuery) {
  assertCanViewMembers(ctx);
  const filter: Record<string, unknown> = {};
  const and: Record<string, unknown>[] = [];
  if (query.q) and.push(memberSearchFilter(query.q));
  if (query.trainer) filter.assignedTrainerId = query.trainer;
  if (query.batch) filter.batch = query.batch;
  if (and.length) filter.$and = and;

  const all = await membersWithStanding(tx, ctx, filter);
  const counts: Record<string, number> = { all: 0 };
  for (const r of all) {
    counts[r.standing] = (counts[r.standing] ?? 0) + 1;
    counts.all! += 1;
  }
  const matching = query.status === "all" ? all : all.filter((r) => r.standing === query.status);
  const pageRows = matching.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);
  const names = await trainerNames(tx, pageRows.map((r) => r.member.assignedTrainerId));
  const items: MemberListItem[] = pageRows.map(({ member: m, cm, standing }) => ({
    id: m._id,
    memberCode: m.memberCode,
    fullName: m.fullName,
    phone: m.phone,
    email: m.email,
    status: m.status,
    joinedOn: m.joinedOn,
    batch: m.batch,
    hasAccount: Boolean(m.userId),
    trainerId: m.assignedTrainerId,
    trainerName: m.assignedTrainerId ? (names.get(m.assignedTrainerId) ?? null) : null,
    planName: cm?.planName ?? null,
    validUntil: cm?.validUntil ?? null,
    standing,
  }));
  return { items, total: matching.length, page: query.page, pageSize: query.pageSize, counts };
}

function toDetail(r: MemberDoc, trainerName: string | null, cm: CurrentMembership | null, standing: MemberStanding) {
  return {
    id: r._id,
    memberCode: r.memberCode,
    fullName: r.fullName,
    phone: r.phone,
    email: r.email,
    gender: r.gender as string | null,
    dateOfBirth: r.dateOfBirth,
    address: r.address,
    emergencyContactName: r.emergencyContactName,
    emergencyContactPhone: r.emergencyContactPhone,
    joinedOn: r.joinedOn,
    status: r.status,
    batch: r.batch as Batch,
    notes: r.notes,
    hasAccount: Boolean(r.userId),
    userId: r.userId,
    inviteExpiresAt: r.inviteExpiresAt,
    inviteActive: Boolean(r.inviteExpiresAt && r.inviteExpiresAt.getTime() > Date.now()),
    assignedTrainerId: r.assignedTrainerId,
    trainerName,
    qrToken: r.qrToken,
    fitness: {
      fitnessGoal: r.fitnessGoal,
      experienceLevel: r.experienceLevel,
      trainingDaysPerWeek: r.trainingDaysPerWeek,
      sessionMinutes: r.sessionMinutes,
      exercisePreferences: r.exercisePreferences,
      limitations: r.limitations,
      limitationTags: r.limitationTags ?? [],
      medicalClearanceRequired: Boolean(r.medicalClearanceRequired),
      medicalClearanceNote: r.medicalClearanceNote,
      healthScreening: r.healthScreening as Record<string, unknown> | null,
    },
    current: cm ? { id: cm.id, planName: cm.planName, startDate: cm.startDate, endDate: cm.endDate, validUntil: cm.validUntil } : null,
    standing,
    deactivatedAt: r.deactivatedAt,
    transferredInFrom: r.transferredInFrom ?? null,
    transferredOutAt: r.transferredOutAt ?? null,
    partnerPrefs: r.partnerPrefs ?? { discoverable: false, headline: null },
    body: { heightCm: r.heightCm ?? null, targetWeightKg: r.targetWeightKg ?? null },
    onboardedAt: r.onboardedAt ?? null,
    createdAt: r.createdAt,
  };
}

/** Loads one member, enforcing gym and trainer visibility. */
export async function getMember(tx: Tx, ctx: GymContext, memberId: string) {
  const isSelf = ctx.memberId === memberId;
  if (!isSelf) assertCanViewMembers(ctx);
  const r = await tx.members.findOne({ _id: memberId, ...(isSelf ? {} : visibilityFilter(ctx)) });
  if (!r) throw notFound("Member not found.");
  const today = gymToday(ctx);
  const cm = (await currentMemberships(tx, [r._id], today)).get(r._id) ?? null;
  const trainer = r.assignedTrainerId ? await tx.gymStaff.findOne({ _id: r.assignedTrainerId }, { projection: { fullName: 1 } }) : null;
  return toDetail(r, trainer?.fullName ?? null, cm, standingOf(r.status, cm, today, soonDays(ctx)));
}
export type MemberDetail = Awaited<ReturnType<typeof getMember>>;

async function assertTrainerInGym(tx: Tx, trainerId: string | null | undefined) {
  if (!trainerId) return;
  const t = await tx.gymStaff.findOne({ _id: trainerId }, { projection: { status: 1 } });
  if (!t || t.status === "disabled") throw badRequest("Choose a trainer from this gym.");
}

function phoneConflict(err: unknown): never {
  const c = uniqueViolation(err);
  if (c === "members_gym_phone_key") {
    throw conflict("Another member already uses this phone number.", { fieldErrors: { phone: "Already used by another member" } });
  }
  throw err;
}

export async function newMemberCode(tx: Tx, gymId: string) {
  return `M${String(await nextCounter(tx, gymId, "member_code")).padStart(4, "0")}`;
}

/** A new member document with every field set (defaults for the optional ones). */
export function memberDefaults(now = new Date()): Omit<MemberDoc, "_id" | "gymId" | "memberCode" | "fullName" | "joinedOn" | "qrToken"> {
  return {
    userId: null,
    phone: null,
    email: null,
    gender: null,
    dateOfBirth: null,
    address: null,
    emergencyContactName: null,
    emergencyContactPhone: null,
    status: "active",
    assignedTrainerId: null,
    notes: null,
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
  };
}

type MemberCreateData = Omit<z.output<typeof memberCreateSchema>, "batch"> & { batch?: Batch };

export async function createMember(tx: Tx, ctx: GymContext, input: MemberCreateData) {
  if (!hasPermission(ctx, "members.manage")) {
    // Trainers can add members; the member is assigned to them so they can coach them.
    requirePermission(ctx, "members.add");
    if (!ctx.staffId) throw forbidden();
    input = { ...input, assignedTrainerId: ctx.staffId };
  } else if (input.assignedTrainerId) {
    requirePermission(ctx, "members.assign_trainer");
    await assertTrainerInGym(tx, input.assignedTrainerId);
  }
  const invite = input.phone || input.email ? newInvite() : null;
  try {
    const row = await tx.members.insertOne({
      ...memberDefaults(),
      memberCode: await newMemberCode(tx, ctx.gym.id),
      fullName: input.fullName,
      phone: input.phone,
      email: input.email,
      gender: (input.gender ?? null) as MemberDoc["gender"],
      dateOfBirth: input.dateOfBirth ?? null,
      address: input.address ?? null,
      emergencyContactName: input.emergencyContactName ?? null,
      emergencyContactPhone: input.emergencyContactPhone ?? null,
      notes: input.notes ?? null,
      joinedOn: input.joinedOn ?? gymToday(ctx),
      assignedTrainerId: input.assignedTrainerId ?? null,
      batch: input.batch ?? "any",
      qrToken: randomToken(18),
      inviteTokenHash: invite?.tokenHash ?? null,
      inviteExpiresAt: invite?.expiresAt ?? null,
    });
    await audit(tx, ctx, "member.create", "member", row._id);
    return { id: row._id, memberCode: row.memberCode, inviteUrl: invite ? inviteUrl(invite.token) : null };
  } catch (err) {
    phoneConflict(err);
  }
}

export async function updateMember(tx: Tx, ctx: GymContext, memberId: string, input: z.output<typeof memberUpdateSchema>) {
  requirePermission(ctx, "members.manage");
  await getMember(tx, ctx, memberId);
  if (input.assignedTrainerId !== undefined) {
    requirePermission(ctx, "members.assign_trainer");
    await assertTrainerInGym(tx, input.assignedTrainerId);
  }
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  for (const key of [
    "fullName",
    "phone",
    "email",
    "gender",
    "dateOfBirth",
    "address",
    "emergencyContactName",
    "emergencyContactPhone",
    "notes",
    "assignedTrainerId",
    "batch",
  ] as const) {
    if (input[key] !== undefined) patch[key] = input[key];
  }
  if (input.joinedOn) patch.joinedOn = input.joinedOn;
  try {
    await tx.members.updateOne({ _id: memberId }, { $set: patch });
  } catch (err) {
    phoneConflict(err);
  }
  await audit(tx, ctx, "member.update", "member", memberId, { fields: Object.keys(patch) });
  return getMember(tx, ctx, memberId);
}

export async function setMemberStatus(tx: Tx, ctx: GymContext, memberId: string, status: "active" | "inactive") {
  requirePermission(ctx, "members.manage");
  await getMember(tx, ctx, memberId);
  await tx.members.updateOne(
    { _id: memberId },
    { $set: { status, deactivatedAt: status === "inactive" ? new Date() : null, updatedAt: new Date() } },
  );
  await audit(tx, ctx, status === "inactive" ? "member.deactivate" : "member.activate", "member", memberId);
}

export async function assignTrainer(tx: Tx, ctx: GymContext, memberId: string, trainerId: string | null) {
  requirePermission(ctx, "members.assign_trainer");
  await getMember(tx, ctx, memberId);
  await assertTrainerInGym(tx, trainerId);
  await tx.members.updateOne({ _id: memberId }, { $set: { assignedTrainerId: trainerId, updatedAt: new Date() } });
  await audit(tx, ctx, "member.assign_trainer", "member", memberId, { trainerId });
}

/** New member-portal invite link (replaces any earlier one). */
export async function createMemberInvite(tx: Tx, ctx: GymContext, memberId: string) {
  // Trainers can invite the members they added (getMember limits them to their own members).
  if (!hasPermission(ctx, "members.manage")) requirePermission(ctx, "members.add");
  const member = await getMember(tx, ctx, memberId);
  if (member.hasAccount) throw conflict("This member already has an account.");
  if (!member.phone && !member.email) throw badRequest("Add a phone number or email first.");
  const invite = newInvite();
  await tx.members.updateOne(
    { _id: memberId },
    { $set: { inviteTokenHash: invite.tokenHash, inviteExpiresAt: invite.expiresAt, updatedAt: new Date() } },
  );
  await audit(tx, ctx, "member.invite", "member", memberId);
  return { inviteUrl: inviteUrl(invite.token), expiresAt: invite.expiresAt, phone: member.phone, fullName: member.fullName };
}

/** Replaces a member's QR code (e.g. if a screenshot was shared). */
export async function regenerateQr(tx: Tx, ctx: GymContext, memberId: string) {
  requirePermission(ctx, "members.manage");
  await getMember(tx, ctx, memberId);
  await tx.members.updateOne({ _id: memberId }, { $set: { qrToken: randomToken(18), updatedAt: new Date() } });
  await audit(tx, ctx, "member.qr_regenerate", "member", memberId);
}
