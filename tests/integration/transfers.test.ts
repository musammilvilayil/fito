import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { inGym, resolveGymContext, type GymContext } from "@/server/auth/context";
import { resolveSession, type SessionInfo } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { acceptInvite } from "@/server/modules/auth/service";
import { joinGym } from "@/server/modules/auth/member-signup";
import { updateGymSettings } from "@/server/modules/gyms/service";
import { sellMembership } from "@/server/modules/memberships/service";
import { createMember, createMemberInvite, getMember } from "@/server/modules/members/service";
import { listNotifications } from "@/server/modules/notifications/service";
import { duesForMember } from "@/server/modules/payments/service";
import { createPlan } from "@/server/modules/plans/service";
import { inviteStaff } from "@/server/modules/staff/service";
import {
  cancelTransfer,
  consentAndComplete,
  decideTransfer,
  gymTransfers,
  myTransfers,
  requestTransfer,
  transferDestinations,
} from "@/server/modules/transfers/service";
import { gymSettingsSchema } from "@/shared/schemas/gym";
import { transferConsentSchema, transferDecisionSchema, transferRequestSchema } from "@/shared/schemas/transfer";
import { contextFor, meta, newGym, resetDb, testDb, uniquePhone } from "../support/db";

const base = { email: null, gender: null, dateOfBirth: "1995-04-02", address: "MG Road, Kochi", emergencyContactName: "Anu", emergencyContactPhone: null, notes: null, joinedOn: null, assignedTrainerId: null };
const status = (e: unknown) => (e instanceof AppError ? e.status : String(e));
const col = async (name: string) => (await testDb()).collection<Record<string, unknown> & { _id: string }>(name);
const sessionOf = async (token: string) => (await resolveSession(token))!;

async function plan(owner: GymContext, name: string, price = 150000, admission = 0) {
  return inGym(owner, (tx) => createPlan(tx, owner, { name, description: null, durationUnit: "months", durationValue: 1, price, admissionFee: admission, isActive: true }));
}

/** A member of the owner's gym with an app account and an unpaid active membership (so they have dues). */
async function memberWithDues(owner: GymContext) {
  const m = (await inGym(owner, (tx) => createMember(tx, owner, { ...base, fullName: "Transfer Member", phone: uniquePhone(), batch: "any" })))!;
  const p = await plan(owner, "Monthly A", 120000);
  await inGym(owner, (tx) =>
    sellMembership(tx, owner, { memberId: m.id, planId: p.id, startDate: null, chargeAdmission: false, discountType: "amount", discountValue: null, discountNote: null, payNow: false } as never),
  );
  const inv = await inGym(owner, (tx) => createMemberInvite(tx, owner, m.id));
  const s = await acceptInvite({ token: inv.inviteUrl.split("/").pop()!, password: "member-pass-1" }, null, meta);
  return { memberId: m.id, token: s.token!, session: await sessionOf(s.token!) };
}

async function frontDesk(owner: GymContext) {
  const inv = await inGym(owner, (tx) => inviteStaff(tx, owner, { fullName: "Desk", phone: uniquePhone(), email: null, role: "receptionist", specializations: [] }));
  return contextFor((await acceptInvite({ token: inv.inviteUrl.split("/").pop()!, password: "staff-pass-1" }, null, meta)).token!);
}

const req = (toGymId: string, reason = "Moving to Aluva for work") => transferRequestSchema.parse({ toGymId, reason });
const decide = (ctx: GymContext, id: string, d: Record<string, unknown>) => inGym(ctx, (tx) => decideTransfer(tx, ctx, id, transferDecisionSchema.parse(d)));
const consent = (s: SessionInfo, id: string, categories: string[]) => consentAndComplete(s, id, transferConsentSchema.parse({ categories, confirm: true }));

/** Some history at the current gym, written directly. */
async function addHistory(gymId: string, memberId: string) {
  const now = new Date();
  const planId = randomUUID();
  await (await col("workoutPlans")).insertOne({
    _id: planId,
    gymId,
    memberId,
    trainerId: null,
    name: "Strength Base",
    goal: "strength",
    status: "archived",
    source: "manual",
    currentVersion: 1,
    approvedByStaffId: null,
    approvedAt: null,
    rejectedReason: null,
    startDate: "2026-10-01",
    createdByStaffId: null,
    createdAt: now,
    updatedAt: now,
  });
  await (await col("workoutPlanVersions")).insertOne({
    _id: randomUUID(),
    gymId,
    planId,
    version: 1,
    content: { days: [{ key: "A", title: "Day A", exercises: [] }] },
    changeSummary: null,
    aiGenerationId: null,
    createdByStaffId: null,
    createdAt: now,
  });
  await (await col("workoutLogs")).insertOne({
    _id: randomUUID(),
    gymId,
    memberId,
    planId,
    planVersion: 1,
    dayKey: "A",
    performedOn: "2026-10-02",
    entries: [],
    completedExercises: 4,
    totalExercises: 5,
    difficulty: 3,
    notes: null,
    createdAt: now,
    updatedAt: now,
  });
  await (await col("progressEntries")).insertOne({
    _id: randomUUID(),
    gymId,
    memberId,
    recordedOn: "2026-10-02",
    weightKg: 78,
    bodyFatPct: null,
    measurements: null,
    notes: null,
    recordedByUserId: null,
    createdAt: now,
  });
  await (await col("members")).updateOne(
    { _id: memberId },
    { $set: { fitnessGoal: "strength", experienceLevel: "intermediate", healthScreening: { heartCondition: false }, medicalClearanceNote: "Cleared by Dr. K" } },
  );
}

describe("Gym Transfer", () => {
  beforeEach(resetDb);

  it("moves a member from Gym A to Gym B through both approvals and the member's consent", async () => {
    const a = await newGym("Iron Temple Kochi");
    const b = await newGym("Muscle Garage Aluva");
    const m = await memberWithDues(a.ctx);
    await addHistory(a.ctx.gym.id, m.memberId);
    const duesBefore = await inGym(a.ctx, (tx) => duesForMember(tx, a.ctx, m.memberId));
    expect(duesBefore).toBe(120000);

    // The member finds Gym B (their own gym isn't offered) and asks to move.
    const destinations = await transferDestinations(m.session, "");
    expect(destinations.map((g) => g.name)).toEqual(["Muscle Garage Aluva"]);
    const t = await requestTransfer(m.session, req(b.ctx.gym.id));
    expect(t.status).toBe("pending_current_gym");

    // Gym B doesn't see the request before Gym A releases the member; Gym A sees it with the dues.
    expect((await inGym(b.ctx, (tx) => gymTransfers(tx, b.ctx))).incoming).toEqual([]);
    const outgoing = (await inGym(a.ctx, (tx) => gymTransfers(tx, a.ctx))).outgoing;
    expect(outgoing).toMatchObject([{ id: t.id, memberName: "Transfer Member", duesPaise: 120000, memberId: m.memberId }]);
    expect((await inGym(a.ctx, (tx) => listNotifications(tx, a.ctx))).items[0]?.title).toContain("asked to transfer to Muscle Garage Aluva");

    // Front desk can't decide; Gym B can't decide out of turn.
    const desk = await frontDesk(a.ctx);
    expect(status(await decide(desk, t.id, { approve: true }).catch((e) => e))).toBe(403);
    expect(status(await decide(b.ctx, t.id, { approve: true }).catch((e) => e))).toBe(409);

    // Gym A releases; Gym B accepts with its own plan and start date (admission waived).
    await decide(a.ctx, t.id, { approve: true, note: "All the best!" });
    const incoming = (await inGym(b.ctx, (tx) => gymTransfers(tx, b.ctx))).incoming;
    expect(incoming).toMatchObject([{ id: t.id, status: "pending_destination_gym", duesPaise: 0, memberId: null }]);
    const bPlan = await plan(b.ctx, "Quarterly B", 400000, 50000);
    await decide(b.ctx, t.id, { approve: true, planId: bPlan.id, startDate: null, chargeAdmission: false });
    const waiting = (await myTransfers(m.session))[0]!;
    expect(waiting).toMatchObject({ status: "pending_member_consent", toDecision: { planName: "Quarterly B", chargeAdmission: false } });

    // The member shares profile and workout history only.
    const done = await consent(m.session, t.id, ["profile", "workout_history"]);
    expect(done.transfer).toMatchObject({ status: "completed", consent: { categories: ["profile", "workout_history"], version: "2026-12-v1" } });

    // Gym A: record kept for its ledger, unlinked and closed; dues stay with Gym A.
    const old = (await (await col("members")).findOne({ _id: m.memberId }))!;
    expect(old).toMatchObject({ userId: null, status: "inactive" });
    expect(old.transferredOutAt).toBeInstanceOf(Date);
    expect(await inGym(a.ctx, (tx) => duesForMember(tx, a.ctx, m.memberId))).toBe(120000);

    // Gym B: new record with the consented data only, and the chosen (unpaid) membership.
    const fresh = await inGym(b.ctx, (tx) => getMember(tx, b.ctx, done.memberId));
    expect(fresh).toMatchObject({ fullName: "Transfer Member", dateOfBirth: "1995-04-02", hasAccount: true });
    const freshDoc = (await (await col("members")).findOne({ _id: done.memberId }))!;
    expect(freshDoc).toMatchObject({ gymId: b.ctx.gym.id, fitnessGoal: null, healthScreening: null, medicalClearanceNote: null, transferredInFrom: { transferId: t.id, gymName: "Iron Temple Kochi" } });
    const ms = await (await col("memberships")).find({ gymId: b.ctx.gym.id, memberId: done.memberId }).toArray();
    expect(ms).toMatchObject([{ planName: "Quarterly B", totalPaise: 400000, admissionFeePaise: 0, state: "active" }]);
    expect(await inGym(b.ctx, (tx) => duesForMember(tx, b.ctx, done.memberId))).toBe(400000);
    const copied = await (await col("workoutPlans")).find({ gymId: b.ctx.gym.id, memberId: done.memberId }).toArray();
    expect(copied).toMatchObject([{ status: "archived", name: "Strength Base (from Iron Temple Kochi)" }]);
    expect(await (await col("workoutLogs")).countDocuments({ gymId: b.ctx.gym.id, memberId: done.memberId, planId: copied[0]!._id })).toBe(1);
    expect(await (await col("progressEntries")).countDocuments({ gymId: b.ctx.gym.id })).toBe(0); // not consented
    // Gym A keeps its own copies.
    expect(await (await col("workoutLogs")).countDocuments({ gymId: a.ctx.gym.id })).toBe(1);

    // The account now belongs to Gym B only; Gym A's data is out of reach.
    const after = await resolveGymContext(await sessionOf(m.token));
    expect(after.kind === "ok" && after.ctx.gym.name).toBe("Muscle Garage Aluva");
    expect(after.kind === "ok" && after.ctx.memberships.map((x) => x.gymName)).toEqual(["Muscle Garage Aluva"]);
    expect(status(await resolveGymContext(await sessionOf(m.token), a.ctx.gym.id).catch((e) => e))).toBe(403);
    expect(await (await col("members")).countDocuments({ userId: (await sessionOf(m.token)).user.id })).toBe(1);

    // Both gyms are told; every step is in both audit logs and at platform level.
    expect((await inGym(a.ctx, (tx) => listNotifications(tx, a.ctx))).items[0]?.title).toContain("has moved to Muscle Garage Aluva");
    expect((await inGym(b.ctx, (tx) => listNotifications(tx, b.ctx))).items[0]?.title).toContain("joined by transfer from Iron Temple Kochi");
    const actions = async (gymId: string | null) => (await (await col("auditLogs")).find({ gymId, entityId: t.id }).sort({ createdAt: 1 }).toArray()).map((r) => r.action);
    expect(await actions(a.ctx.gym.id)).toEqual(["transfer.requested", "transfer.approved_by_current_gym", "transfer.accepted_by_new_gym", "transfer.completed"]);
    expect(await actions(b.ctx.gym.id)).toEqual(["transfer.approved_by_current_gym", "transfer.accepted_by_new_gym", "transfer.completed"]);
    expect(await actions(null)).toHaveLength(4);

    // A completed transfer can't be replayed.
    expect(status(await consent(m.session, t.id, ["profile"]).catch((e) => e))).toBe(409);
  });

  it("copies health and progress data only when the member ticks them", async () => {
    const a = await newGym("Gym A");
    const b = await newGym("Gym B");
    const m = await memberWithDues(a.ctx);
    await addHistory(a.ctx.gym.id, m.memberId);
    const t = await requestTransfer(m.session, req(b.ctx.gym.id));
    await decide(a.ctx, t.id, { approve: true });
    await decide(b.ctx, t.id, { approve: true }); // no plan: the front desk sells one later
    const done = await consent(m.session, t.id, ["profile", "fitness_profile", "progress", "health_screening"]);
    const fresh = (await (await col("members")).findOne({ _id: done.memberId }))!;
    expect(fresh).toMatchObject({ fitnessGoal: "strength", experienceLevel: "intermediate", healthScreening: { heartCondition: false }, medicalClearanceNote: "Cleared by Dr. K" });
    expect(await (await col("progressEntries")).countDocuments({ gymId: b.ctx.gym.id, memberId: done.memberId })).toBe(1);
    expect(await (await col("workoutPlans")).countDocuments({ gymId: b.ctx.gym.id })).toBe(0);
    expect(await (await col("memberships")).countDocuments({ gymId: b.ctx.gym.id })).toBe(0);
    expect((await inGym(b.ctx, (tx) => listNotifications(tx, b.ctx))).items[0]?.body).toContain("Sell them a membership");
  });

  it("refuses invalid requests and keeps one open transfer per person", async () => {
    const a = await newGym("Gym A");
    const b = await newGym("Gym B");
    const closed = await newGym("Closed Gym");
    await inGym(closed.ctx, (tx) =>
      updateGymSettings(tx, closed.ctx, gymSettingsSchema.parse({ expiringSoonDays: 7, sessionMinutes: 90, openingHours: null, acceptTransfers: false })),
    );
    const m = await memberWithDues(a.ctx);

    // Not a member anywhere yet.
    const { registerMember } = await import("@/server/modules/auth/member-signup");
    const stranger = await sessionOf((await registerMember({ fullName: "No Gym", phone: uniquePhone(), email: null, password: "member-pass-1" }, meta)).token);
    expect(status(await requestTransfer(stranger, req(b.ctx.gym.id)).catch((e) => e))).toBe(400);

    expect(status(await requestTransfer(m.session, req(a.ctx.gym.id)).catch((e) => e))).toBe(400); // same gym
    expect(status(await requestTransfer(m.session, req(closed.ctx.gym.id)).catch((e) => e))).toBe(404);
    expect((await transferDestinations(m.session, "")).map((g) => g.name)).toEqual(["Gym B"]);

    const t = await requestTransfer(m.session, req(b.ctx.gym.id));
    expect(status(await requestTransfer(m.session, req(b.ctx.gym.id)).catch((e) => e))).toBe(409);

    // Someone else can't cancel or consent to it.
    const other = await memberWithDues(b.ctx);
    expect(status(await cancelTransfer(other.session, t.id).catch((e) => e))).toBe(404);
    expect(status(await consent(other.session, t.id, ["profile"]).catch((e) => e))).toBe(404);
    // Consent before both gyms agreed is refused.
    expect(status(await consent(m.session, t.id, ["profile"]).catch((e) => e))).toBe(409);
    // An unrelated gym can't see or decide it.
    expect((await inGym(closed.ctx, (tx) => gymTransfers(tx, closed.ctx))).outgoing).toEqual([]);
    expect(status(await decide(closed.ctx, t.id, { approve: true }).catch((e) => e))).toBe(404);

    // Cancelling frees the slot for a new request.
    expect((await cancelTransfer(m.session, t.id)).status).toBe("cancelled");
    expect((await requestTransfer(m.session, req(b.ctx.gym.id))).status).toBe("pending_current_gym");

    // Still no multi-gym membership: joining Gym B directly is refused.
    expect(status(await joinGym(m.session, b.ctx.gym.id).catch((e) => e))).toBe(409);

    // Schema rules: declining needs a note; consent must include the basic profile and the confirmation.
    expect(transferDecisionSchema.safeParse({ approve: false }).success).toBe(false);
    expect(transferConsentSchema.safeParse({ categories: ["progress"], confirm: true }).success).toBe(false);
    expect(transferConsentSchema.safeParse({ categories: ["profile"], confirm: false }).success).toBe(false);
  });

  it("closes the transfer when either gym declines, and tells the member why", async () => {
    const a = await newGym("Gym A");
    const b = await newGym("Gym B");
    const m = await memberWithDues(a.ctx);

    const t1 = await requestTransfer(m.session, req(b.ctx.gym.id));
    await decide(a.ctx, t1.id, { approve: false, note: "Please clear your dues first." });
    const [declined] = await myTransfers(m.session);
    expect(declined).toMatchObject({ status: "rejected", fromDecision: { approved: false, note: "Please clear your dues first." } });
    const memberCtx = await contextFor(m.token);
    expect((await inGym(memberCtx, (tx) => listNotifications(tx, memberCtx))).items[0]).toMatchObject({ title: "Gym A declined your transfer", body: "Please clear your dues first." });

    const t2 = await requestTransfer(m.session, req(b.ctx.gym.id));
    await decide(a.ctx, t2.id, { approve: true });
    await decide(b.ctx, t2.id, { approve: false, note: "We're full this month." });
    expect((await myTransfers(m.session))[0]).toMatchObject({ status: "rejected", toDecision: { approved: false } });
    expect(status(await consent(m.session, t2.id, ["profile"]).catch((e) => e))).toBe(409);
    // Nothing moved.
    expect((await (await col("members")).findOne({ _id: m.memberId }))!.userId).toBe(m.session.user.id);
    expect(await (await col("members")).countDocuments({ gymId: b.ctx.gym.id })).toBe(0);
  });

  it("expires transfers left undecided", async () => {
    const a = await newGym("Gym A");
    const b = await newGym("Gym B");
    const m = await memberWithDues(a.ctx);
    const t = await requestTransfer(m.session, req(b.ctx.gym.id));
    await (await col("gymTransfers")).updateOne({ _id: t.id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });

    expect(status(await decide(a.ctx, t.id, { approve: true }).catch((e) => e))).toBe(409);
    expect((await myTransfers(m.session))[0]).toMatchObject({ status: "expired" });
    // The person can ask again.
    expect((await requestTransfer(m.session, req(b.ctx.gym.id))).status).toBe("pending_current_gym");
  });

  it("refuses a destination plan from another gym and start dates out of range", async () => {
    const a = await newGym("Gym A");
    const b = await newGym("Gym B");
    const m = await memberWithDues(a.ctx);
    const t = await requestTransfer(m.session, req(b.ctx.gym.id));
    await decide(a.ctx, t.id, { approve: true });
    const aPlan = await plan(a.ctx, "A only");
    expect(status(await decide(b.ctx, t.id, { approve: true, planId: aPlan.id }).catch((e) => e))).toBe(400);
    expect(status(await decide(b.ctx, t.id, { approve: true, startDate: "2020-01-01" }).catch((e) => e))).toBe(400);
  });
});
