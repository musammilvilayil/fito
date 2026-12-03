import "server-only";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { addDays, todayIn, type ISODate } from "@/shared/dates";
import { periodEnd } from "@/shared/membership";
import {
  OPEN_TRANSFER_STATUSES,
  TRANSFER_CONSENT_VERSION,
  TRANSFER_EXPIRY_DAYS,
  TRANSFER_STATUS_LABELS,
  type TransferDataCategory,
  type transferConsentSchema,
  type transferDecisionSchema,
  type transferRequestSchema,
} from "@/shared/schemas/transfer";
import { hasPermission, requirePermission, type GymContext } from "../../auth/context";
import { randomToken } from "../../auth/crypto";
import { rateLimit, type SessionInfo } from "../../auth/session";
import { escapeRegex, withScope, type Tx } from "../../db/scope";
import type { GymTransferDoc, MemberDoc } from "../../db/types";
import { badRequest, conflict, forbidden, notFound } from "../../errors";
import { auditPlatform } from "../audit";
import { duesByMember } from "../payments/service";
import { newMemberCode } from "../members/service";
import { notifyInGym, notifyStaff } from "../notifications/service";

/**
 * Gym Transfer: a member moves from Gym A to Gym B. Not multi-gym
 * membership: the account belongs to one gym before and after.
 *
 *   pending_current_gym → pending_destination_gym → pending_member_consent → completed
 *   (any open state) → rejected | cancelled | expired
 *
 * Gym A's ledger (payments, receipts, dues) stays with Gym A. Gym B chooses
 * its own plan, start date and fees. Data beyond the basic profile moves only
 * with the member's explicit consent per category, recorded with a consent
 * version. Every step is audited in both gyms and at platform level.
 *
 * Transfers live in a global collection because they span two gyms; every
 * read here filters by the person or by the staff member's own gym.
 */

type Actor = { userId: string; name: string };
const DESK: ("owner" | "manager" | "receptionist")[] = ["owner", "manager", "receptionist"];

export type TransferView = ReturnType<typeof viewOf>;

function viewOf(t: GymTransferDoc, side: "member" | "from" | "to") {
  return {
    id: t._id,
    status: t.status,
    statusLabel: TRANSFER_STATUS_LABELS[t.status],
    memberName: t.memberName,
    fromGym: { id: t.fromGymId, name: t.fromGymName },
    toGym: { id: t.toGymId, name: t.toGymName },
    reason: t.reason,
    fromDecision: t.fromDecision ? { approved: t.fromDecision.approved, note: t.fromDecision.note, at: t.fromDecision.at, byName: t.fromDecision.byName } : null,
    toDecision: t.toDecision
      ? {
          approved: t.toDecision.approved,
          note: t.toDecision.note,
          at: t.toDecision.at,
          byName: t.toDecision.byName,
          planName: t.toDecision.planName,
          startDate: t.toDecision.startDate,
          chargeAdmission: t.toDecision.chargeAdmission,
        }
      : null,
    consent: t.consent,
    // Each gym sees its own member record only.
    memberId: side === "from" ? t.fromMemberId : side === "to" ? t.newMemberId : null,
    expiresAt: t.expiresAt,
    completedAt: t.completedAt,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    history: t.history.map((h) => ({ at: h.at, action: h.action, note: h.note })),
  };
}

const isOpen = (t: GymTransferDoc) => OPEN_TRANSFER_STATUSES.includes(t.status);

/** A copy without its identity, to insert into the new gym under a fresh id. */
function strip<T extends { _id: string; gymId: string }>(doc: T): Omit<T, "_id" | "gymId"> {
  const copy: Partial<T> = { ...doc };
  delete copy._id;
  delete copy.gymId;
  return copy as Omit<T, "_id" | "gymId">;
}

/** Marks open transfers past their deadline as expired (run before reads). */
async function expireStale(tx: Tx, filter: Record<string, unknown>) {
  const now = new Date();
  const stale = await tx.gymTransfers.find({ ...filter, status: { $in: OPEN_TRANSFER_STATUSES }, expiresAt: { $lt: now } }).toArray();
  for (const t of stale) {
    await tx.gymTransfers.updateOne(
      { _id: t._id, status: t.status },
      {
        $set: { status: "expired", openKey: null, updatedAt: now },
        $push: { history: { at: now, actorUserId: null, action: "expired", note: `No decision within ${TRANSFER_EXPIRY_DAYS} days.` } },
      },
    );
    await notifyInGym(tx, t.fromGymId, [{ userId: t.userId, type: "transfer.expired", title: `Your transfer to ${t.toGymName} expired`, link: "/me/profile/transfer" }]);
  }
}

async function load(tx: Tx, id: string) {
  const t = await tx.gymTransfers.byId(id);
  if (!t) throw notFound("Transfer not found.");
  return t;
}

/** Moves a transfer to a new state, only if it is still in the expected one (concurrent decisions). */
async function advance(tx: Tx, t: GymTransferDoc, expected: GymTransferDoc["status"], set: Partial<GymTransferDoc>, actor: Actor | null, action: string, note: string | null) {
  const now = new Date();
  const closes = set.status && !OPEN_TRANSFER_STATUSES.includes(set.status);
  const updated = await tx.gymTransfers.findOneAndUpdate(
    { _id: t._id, status: expected, expiresAt: { $gte: now } },
    {
      $set: { ...set, ...(closes ? { openKey: null } : {}), updatedAt: now },
      $push: { history: { at: now, actorUserId: actor?.userId ?? null, action, note } },
    },
  );
  if (!updated) throw conflict("This transfer changed meanwhile (decided, cancelled or expired). Reload and try again.");
  await auditPlatform(tx, actor?.userId ?? null, `transfer.${action}`, "gym_transfer", t._id, { from: t.fromGymId, to: t.toGymId, note });
  for (const gymId of [t.fromGymId, t.toGymId]) {
    await tx.forGym(gymId).auditLogs.insertOne({
      actorUserId: actor?.userId ?? null,
      action: `transfer.${action}`,
      entityType: "gym_transfer",
      entityId: t._id,
      metadata: { note },
      createdAt: now,
    });
  }
  return updated;
}

/* -------------------------------------------------------------- member */

/** The member's transfers, newest first. */
export async function myTransfers(session: SessionInfo) {
  return withScope({ userId: session.user.id }, async (tx) => {
    await expireStale(tx, { userId: session.user.id });
    const rows = await tx.gymTransfers.find({ userId: session.user.id }).sort({ createdAt: -1 }).limit(20).toArray();
    return rows.map((t) => viewOf(t, "member"));
  });
}

/** Gyms the member could move to (open to transfers, not their current gym). */
export async function transferDestinations(session: SessionInfo, query: string | undefined) {
  return withScope({ userId: session.user.id }, async (tx) => {
    const current = await currentMemberRecord(tx, session.user.id);
    const q = (query ?? "").trim();
    const pattern = q ? new RegExp(escapeRegex(q), "i") : null;
    const gyms = await tx.gyms
      .find(
        {
          _id: { $ne: current?.gymId ?? "" },
          "settings.acceptTransfers": { $ne: false },
          "settings.demo": { $ne: true },
          ...(pattern ? { $or: [{ name: pattern }, { city: pattern }] } : {}),
        },
        { projection: { name: 1, city: 1, state: 1 } },
      )
      .sort({ name: 1 })
      .limit(20)
      .toArray();
    return gyms.map((g) => ({ id: g._id, name: g.name, city: g.city, state: g.state }));
  });
}

async function currentMemberRecord(tx: Tx, userId: string) {
  // Pre-authorisation lookup: which gym is this account a member of?
  return tx.unscoped("members").findOne({ userId, transferredOutAt: null });
}

export async function requestTransfer(session: SessionInfo, input: z.output<typeof transferRequestSchema>) {
  await rateLimit(`transfer:user:${session.user.id}`, 5, 24 * 3600);
  const user = session.user;
  const result = await withScope({ userId: user.id }, async (tx) => {
    await expireStale(tx, { userId: user.id });
    const member = await currentMemberRecord(tx, user.id);
    if (!member) throw badRequest("You aren't a member of a gym yet. Join a gym instead.");
    if (member.status === "inactive") throw badRequest("Your membership record is deactivated. Ask your gym's front desk first.");
    if (member.gymId === input.toGymId) throw badRequest("You're already a member of this gym.");
    const [from, to] = [await tx.gyms.byId(member.gymId), await tx.gyms.byId(input.toGymId)];
    if (!from) throw notFound("Your current gym wasn't found.");
    if (!to || to.settings?.acceptTransfers === false || to.settings?.demo) throw notFound("This gym isn't accepting transfers in FITO.");
    if (await tx.gymTransfers.exists({ userId: user.id, status: { $in: OPEN_TRANSFER_STATUSES } })) {
      throw conflict("You already have a transfer in progress. Cancel it first to request a different one.");
    }

    const now = new Date();
    const transfer: GymTransferDoc = {
      _id: randomUUID(),
      userId: user.id,
      memberName: member.fullName,
      fromGymId: from._id,
      fromGymName: from.name,
      fromMemberId: member._id,
      toGymId: to._id,
      toGymName: to.name,
      reason: input.reason,
      status: "pending_current_gym",
      openKey: user.id,
      fromDecision: null,
      toDecision: null,
      consent: null,
      newMemberId: null,
      expiresAt: new Date(now.getTime() + TRANSFER_EXPIRY_DAYS * 86_400_000),
      completedAt: null,
      history: [{ at: now, actorUserId: user.id, action: "requested", note: input.reason }],
      createdAt: now,
      updatedAt: now,
    };
    try {
      await tx.gymTransfers.insertOne(transfer);
    } catch (err) {
      if ((err as { code?: number }).code === 11000) throw conflict("You already have a transfer in progress.");
      throw err;
    }
    await auditPlatform(tx, user.id, "transfer.requested", "gym_transfer", transfer._id, { from: from._id, to: to._id });
    await tx.forGym(from._id).auditLogs.insertOne({
      actorUserId: user.id,
      action: "transfer.requested",
      entityType: "gym_transfer",
      entityId: transfer._id,
      metadata: { to: to.name },
      createdAt: now,
    });
    await notifyStaff(tx, from._id, ["owner", "manager"], {
      type: "transfer.requested",
      title: `${member.fullName} asked to transfer to ${to.name}`,
      body: input.reason ?? "Review it under Members → Transfers.",
      link: "/transfers",
    });
    return viewOf(transfer, "member");
  });
  return result;
}

export async function cancelTransfer(session: SessionInfo, id: string) {
  return withScope({ userId: session.user.id }, async (tx) => {
    const t = await load(tx, id);
    if (t.userId !== session.user.id) throw notFound("Transfer not found.");
    if (!isOpen(t)) throw conflict("This transfer is already closed.");
    const updated = await advance(tx, t, t.status, { status: "cancelled" }, { userId: session.user.id, name: session.user.fullName }, "cancelled", null);
    const gyms = t.status === "pending_current_gym" ? [t.fromGymId] : [t.fromGymId, t.toGymId];
    for (const gymId of gyms) {
      await notifyStaff(tx, gymId, ["owner", "manager"], { type: "transfer.cancelled", title: `${t.memberName} cancelled their transfer`, link: "/transfers" });
    }
    return viewOf(updated, "member");
  });
}

/**
 * The member's consent, then completion in one transaction: old-gym access
 * ends, the new gym gets a member record (with only the consented data) and
 * the membership the new gym chose. Gym A keeps its ledger and dues.
 */
export async function consentAndComplete(session: SessionInfo, id: string, input: z.output<typeof transferConsentSchema>) {
  const user = session.user;
  return withScope({ userId: user.id }, async (tx) => {
    await expireStale(tx, { _id: id });
    const t = await load(tx, id);
    if (t.userId !== user.id) throw notFound("Transfer not found.");
    if (t.status !== "pending_member_consent") throw conflict("This transfer isn't waiting for your consent.");

    // Re-validate eligibility at the moment of completion.
    const old = await tx.forGym(t.fromGymId).members.byId(t.fromMemberId);
    if (!old || old.userId !== user.id || old.transferredOutAt) throw conflict("Your membership at your current gym changed. Request the transfer again.");
    const to = await tx.gyms.byId(t.toGymId);
    if (!to || to.settings?.acceptTransfers === false) throw conflict(`${t.toGymName} stopped accepting transfers.`);

    const categories = [...new Set(input.categories)] as TransferDataCategory[];
    const has = (c: TransferDataCategory) => categories.includes(c);
    const now = new Date();
    const today = todayIn(to.timezone);
    const gymB = tx.forGym(t.toGymId);
    const gymA = tx.forGym(t.fromGymId);

    // 1. Member record at the new gym, with only what was consented to.
    const record: Omit<MemberDoc, "gymId"> = {
      _id: randomUUID(),
      userId: user.id,
      memberCode: await newMemberCode(tx, t.toGymId),
      fullName: old.fullName,
      phone: user.phone ?? old.phone,
      email: user.email ?? old.email,
      gender: has("profile") ? old.gender : null,
      dateOfBirth: has("profile") ? old.dateOfBirth : null,
      address: has("profile") ? old.address : null,
      emergencyContactName: has("profile") ? old.emergencyContactName : null,
      emergencyContactPhone: has("profile") ? old.emergencyContactPhone : null,
      joinedOn: today,
      status: "active",
      assignedTrainerId: null,
      notes: `Transferred from ${t.fromGymName} on ${today}.`,
      qrToken: randomToken(18),
      inviteTokenHash: null,
      inviteExpiresAt: null,
      fitnessGoal: has("fitness_profile") ? old.fitnessGoal : null,
      experienceLevel: has("fitness_profile") ? old.experienceLevel : null,
      trainingDaysPerWeek: has("fitness_profile") ? old.trainingDaysPerWeek : null,
      sessionMinutes: has("fitness_profile") ? old.sessionMinutes : null,
      exercisePreferences: has("fitness_profile") ? old.exercisePreferences : null,
      limitations: has("fitness_profile") ? old.limitations : null,
      limitationTags: has("fitness_profile") ? old.limitationTags : [],
      // Without the screening, the new gym runs its own (no clearance is carried over either way).
      healthScreening: has("health_screening") ? old.healthScreening : null,
      medicalClearanceRequired: has("health_screening") ? old.medicalClearanceRequired : false,
      medicalClearanceNote: has("health_screening") ? old.medicalClearanceNote : null,
      batch: "any",
      deactivatedAt: null,
      transferredOutAt: null,
      transferredInFrom: { transferId: t._id, gymName: t.fromGymName },
      createdAt: now,
      updatedAt: now,
    };
    if (record.phone && (await gymB.members.exists({ phone: record.phone, userId: { $ne: user.id } }))) {
      // The new gym already has someone with this number on its register; keep the number off the new record.
      record.notes += " Phone number already on the register: check for a duplicate entry.";
      record.phone = null;
    }
    const created = await gymB.members.insertOne(record);

    // 2. Consented history, copied (Gym A keeps its own copy and its rights to it).
    if (has("workout_history")) {
      const plans = await gymA.workoutPlans.find({ memberId: old._id, status: { $in: ["active", "archived"] } }).toArray();
      for (const p of plans) {
        const version = await gymA.workoutPlanVersions.findOne({ planId: p._id, version: p.currentVersion });
        const planId = randomUUID();
        await gymB.workoutPlans.insertOne({
          _id: planId,
          memberId: created._id,
          trainerId: null,
          name: `${p.name} (from ${t.fromGymName})`,
          goal: p.goal,
          // History only: the new gym's trainer approves any plan the member follows there.
          status: "archived",
          source: "manual",
          currentVersion: 1,
          approvedByStaffId: null,
          approvedAt: null,
          rejectedReason: null,
          startDate: p.startDate,
          createdByStaffId: null,
          createdAt: p.createdAt,
          updatedAt: now,
        });
        await gymB.workoutPlanVersions.insertOne({
          planId,
          version: 1,
          content: version?.content ?? { days: [] },
          changeSummary: `Copied from ${t.fromGymName} with the member's consent`,
          aiGenerationId: null,
          createdByStaffId: null,
          createdAt: now,
        });
        const logs = await gymA.workoutLogs.find({ memberId: old._id, planId: p._id }).toArray();
        if (logs.length) {
          await gymB.workoutLogs.insertMany(logs.map((l) => ({ ...strip(l), memberId: created._id, planId, planVersion: 1 })));
        }
      }
    }
    if (has("progress")) {
      const entries = await gymA.progressEntries.find({ memberId: old._id }).toArray();
      if (entries.length) {
        await gymB.progressEntries.insertMany(entries.map((e) => ({ ...strip(e), memberId: created._id, recordedByUserId: null })));
      }
    }

    // 3. The membership the new gym chose (unpaid: it shows as dues at the new gym).
    let membershipId: string | null = null;
    const decision = t.toDecision!;
    if (decision.planId) {
      const plan = await gymB.membershipPlans.byId(decision.planId);
      if (plan?.isActive) {
        const startDate = (decision.startDate && decision.startDate >= today ? decision.startDate : today) as ISODate;
        const admission = decision.chargeAdmission ? plan.admissionFeePaise : 0;
        const m = await gymB.memberships.insertOne({
          memberId: created._id,
          planId: plan._id,
          planName: plan.name,
          durationUnit: plan.durationUnit,
          durationValue: plan.durationValue,
          kind: "new",
          startDate,
          endDate: periodEnd(startDate, plan.durationUnit, plan.durationValue),
          pricePaise: plan.pricePaise,
          admissionFeePaise: admission,
          discountPaise: 0,
          totalPaise: plan.pricePaise + admission,
          discountNote: null,
          state: "active",
          frozenSince: null,
          totalFrozenDays: 0,
          renewedFromId: null,
          cancelledAt: null,
          cancelReason: null,
          createdByUserId: decision.by,
          createdAt: now,
          updatedAt: now,
        });
        membershipId = m._id;
      }
    }

    // 4. Old-gym access ends: the record stays with Gym A for its ledger, unlinked from the account.
    await gymA.members.updateOne(
      { _id: old._id },
      {
        $set: {
          userId: null,
          status: "inactive",
          deactivatedAt: now,
          transferredOutAt: now,
          notes: [old.notes, `Transferred to ${t.toGymName} on ${today}.`].filter(Boolean).join("\n"),
          updatedAt: now,
        },
      },
    );
    await gymA.equipmentQueue.updateMany({ memberId: old._id, status: { $in: ["waiting", "using"] } }, { $set: { status: "left", endedAt: now } });
    await gymA.attendance.updateMany({ memberId: old._id, checkOutAt: null }, { $set: { checkOutAt: now, autoClosed: true } });
    await gymA.partnerLinks.updateMany(
      { $or: [{ requesterMemberId: old._id }, { addresseeMemberId: old._id }], status: { $in: ["pending", "active"] } },
      { $set: { status: "ended", endedAt: now, endedByMemberId: old._id } },
    );
    await tx.sessions.updateMany({ userId: user.id, activeGymId: t.fromGymId }, { $set: { activeGymId: t.toGymId } });

    const updated = await advance(
      tx,
      t,
      "pending_member_consent",
      { status: "completed", consent: { categories, version: TRANSFER_CONSENT_VERSION, at: now }, newMemberId: created._id, completedAt: now },
      { userId: user.id, name: user.fullName },
      "completed",
      `Shared: ${categories.join(", ")}`,
    );

    const dues = (await duesByMember(gymA, old._id)).reduce((s, r) => s + r.due, 0);
    await notifyStaff(tx, t.fromGymId, DESK, {
      type: "transfer.completed",
      title: `${t.memberName} has moved to ${t.toGymName}`,
      body: dues > 0 ? "Their outstanding dues stay with your gym." : "Their records stay with your gym.",
      link: `/members/${old._id}`,
    });
    await notifyStaff(tx, t.toGymId, DESK, {
      type: "transfer.completed",
      title: `${t.memberName} joined by transfer from ${t.fromGymName}`,
      body: membershipId ? "Their membership is set up and waiting for payment." : "Sell them a membership to activate check-in.",
      link: `/members/${created._id}`,
    });
    await notifyInGym(tx, t.toGymId, [{ userId: user.id, type: "transfer.completed", title: `Welcome to ${t.toGymName}`, body: "Your transfer is complete.", link: "/me" }]);
    return { transfer: viewOf(updated, "member"), gymId: t.toGymId, memberId: created._id };
  });
}

/* --------------------------------------------------------------- staff */

function assertCanSee(ctx: GymContext) {
  if (!hasPermission(ctx, "transfers.approve") && !hasPermission(ctx, "members.manage")) throw forbidden();
}

/** Transfers in and out of this gym. */
export async function gymTransfers(tx: Tx, ctx: GymContext) {
  assertCanSee(ctx);
  await expireStale(tx, { $or: [{ fromGymId: ctx.gym.id }, { toGymId: ctx.gym.id }] });
  // Gym B only learns about a request once Gym A has approved it.
  const outgoing = await tx.gymTransfers.find({ fromGymId: ctx.gym.id }).sort({ updatedAt: -1 }).limit(100).toArray();
  const incoming = await tx.gymTransfers
    .find({ toGymId: ctx.gym.id, status: { $ne: "pending_current_gym" }, fromDecision: { $ne: null } })
    .sort({ updatedAt: -1 })
    .limit(100)
    .toArray();
  const duesFor = async (t: GymTransferDoc) => (isOpen(t) ? (await duesByMember(tx, t.fromMemberId)).reduce((s, r) => s + r.due, 0) : 0);
  const out = [];
  for (const t of outgoing) {
    // Incoming requests that FITO hasn't shown this gym yet are filtered above; dues go to Gym A only.
    out.push({ ...viewOf(t, "from"), direction: "outgoing" as const, duesPaise: await duesFor(t) });
  }
  return {
    outgoing: out,
    incoming: incoming.map((t) => ({ ...viewOf(t, "to"), direction: "incoming" as const, duesPaise: 0 })),
    pending: outgoing.filter((t) => t.status === "pending_current_gym").length + incoming.filter((t) => t.status === "pending_destination_gym").length,
  };
}

/** Gym A approves or declines letting the member go; Gym B accepts (with its own terms) or declines. */
export async function decideTransfer(tx: Tx, ctx: GymContext, id: string, input: z.output<typeof transferDecisionSchema>) {
  requirePermission(ctx, "transfers.approve");
  await expireStale(tx, { _id: id });
  const t = await load(tx, id);
  const actor = { userId: ctx.user.id, name: ctx.user.fullName };
  const decision = { by: ctx.user.id, byName: ctx.user.fullName, at: new Date(), approved: input.approve, note: input.note };

  if (t.fromGymId === ctx.gym.id && t.status === "pending_current_gym") {
    const updated = await advance(
      tx,
      t,
      "pending_current_gym",
      { status: input.approve ? "pending_destination_gym" : "rejected", fromDecision: decision },
      actor,
      input.approve ? "approved_by_current_gym" : "rejected_by_current_gym",
      input.note,
    );
    await notifyInGym(tx, t.fromGymId, [
      {
        userId: t.userId,
        type: input.approve ? "transfer.progress" : "transfer.rejected",
        title: input.approve ? `${t.fromGymName} approved your transfer. ${t.toGymName} reviews it next.` : `${t.fromGymName} declined your transfer`,
        body: input.note,
        link: "/me/profile/transfer",
      },
    ]);
    if (input.approve) {
      await notifyStaff(tx, t.toGymId, ["owner", "manager"], {
        type: "transfer.incoming",
        title: `${t.memberName} wants to transfer in from ${t.fromGymName}`,
        body: "Choose a plan and start date, or decline.",
        link: "/transfers",
      });
    }
    return viewOf(updated, "from");
  }

  if (t.toGymId === ctx.gym.id && t.status === "pending_destination_gym") {
    let plan: { _id: string; name: string } | null = null;
    if (input.approve && input.planId) {
      const p = await tx.membershipPlans.byId(input.planId);
      if (!p || !p.isActive) throw badRequest("Choose an active plan.", { fieldErrors: { planId: "Choose an active plan" } });
      plan = p;
    }
    const today = todayIn(ctx.gym.timezone);
    if (input.startDate && (input.startDate < today || input.startDate > addDays(today, 90))) {
      throw badRequest("Pick a start date from today up to 90 days ahead.", { fieldErrors: { startDate: "Today to 90 days ahead" } });
    }
    const updated = await advance(
      tx,
      t,
      "pending_destination_gym",
      {
        status: input.approve ? "pending_member_consent" : "rejected",
        toDecision: { ...decision, planId: plan?._id ?? null, planName: plan?.name ?? null, startDate: (input.startDate ?? null) as ISODate | null, chargeAdmission: input.chargeAdmission ?? false },
      },
      actor,
      input.approve ? "accepted_by_new_gym" : "rejected_by_new_gym",
      input.note,
    );
    await notifyInGym(tx, t.fromGymId, [
      {
        userId: t.userId,
        type: input.approve ? "transfer.consent_needed" : "transfer.rejected",
        title: input.approve ? `${t.toGymName} accepted you. Review what to share to finish the transfer.` : `${t.toGymName} declined your transfer`,
        body: input.note,
        link: "/me/profile/transfer",
      },
    ]);
    if (!input.approve) {
      await notifyStaff(tx, t.fromGymId, ["owner", "manager"], { type: "transfer.rejected", title: `${t.toGymName} declined ${t.memberName}'s transfer`, link: "/transfers" });
    }
    return viewOf(updated, "to");
  }

  if (t.fromGymId !== ctx.gym.id && t.toGymId !== ctx.gym.id) throw notFound("Transfer not found.");
  throw conflict("This transfer isn't waiting for your gym's decision.");
}
