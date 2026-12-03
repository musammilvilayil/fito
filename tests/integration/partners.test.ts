import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { inGym, type GymContext } from "@/server/auth/context";
import { AppError } from "@/server/errors";
import { acceptInvite } from "@/server/modules/auth/service";
import { localDateOf } from "@/server/modules/gym-time";
import { createMember, createMemberInvite } from "@/server/modules/members/service";
import { listNotifications } from "@/server/modules/notifications/service";
import {
  blockMember,
  discoverPartners,
  endLink,
  invitePartner,
  listPartnerReports,
  myPartners,
  partnerFeed,
  reportMember,
  respondToInvite,
  reviewPartnerReport,
  sendCheer,
  setPartnerPrefs,
  unblockMember,
  updateShares,
} from "@/server/modules/partners/service";
import { partnerCheerSchema, partnerInviteSchema, partnerReportSchema, partnerResponseSchema } from "@/shared/schemas/partners";
import { contextFor, meta, newGym, resetDb, testDb, uniquePhone } from "../support/db";

const base = { email: null, gender: null, dateOfBirth: null, address: null, emergencyContactName: null, emergencyContactPhone: null, notes: null, joinedOn: null, assignedTrainerId: null };
const status = (e: unknown) => (e instanceof AppError ? e.status : String(e));
const col = async (name: string) => (await testDb()).collection<Record<string, unknown> & { _id: string }>(name);

async function member(owner: GymContext, fullName: string, discoverable = true) {
  const m = (await inGym(owner, (tx) => createMember(tx, owner, { ...base, fullName, phone: uniquePhone(), batch: "morning" })))!;
  const inv = await inGym(owner, (tx) => createMemberInvite(tx, owner, m.id));
  const s = await acceptInvite({ token: inv.inviteUrl.split("/").pop()!, password: "member-pass-1" }, null, meta);
  const ctx = await contextFor(s.token!);
  if (discoverable) await inGym(ctx, (tx) => setPartnerPrefs(tx, ctx, { discoverable: true, headline: "Mornings, strength" }));
  return { id: m.id, code: m.memberCode, ctx };
}

const invite = (ctx: GymContext, body: Record<string, unknown>) => inGym(ctx, (tx) => invitePartner(tx, ctx, partnerInviteSchema.parse(body)));
const respond = (ctx: GymContext, id: string, accept: boolean, shares: string[] = []) => inGym(ctx, (tx) => respondToInvite(tx, ctx, id, partnerResponseSchema.parse({ accept, shares })));
const feed = (ctx: GymContext) => inGym(ctx, (tx) => partnerFeed(tx, ctx));

async function logWorkout(gymId: string, memberId: string, at = new Date(), dayKey = "A") {
  await (await col("workoutLogs")).insertOne({
    _id: randomUUID(),
    gymId,
    memberId,
    planId: "plan-x",
    planVersion: 1,
    dayKey,
    performedOn: localDateOf(at, "Asia/Kolkata"),
    entries: [{ weightKg: 100 }],
    completedExercises: 4,
    totalExercises: 5,
    difficulty: 3,
    notes: "private note",
    createdAt: at,
    updatedAt: at,
  });
}

describe("workout partners", () => {
  beforeEach(resetDb);

  it("lets members find only opted-in members of their own gym, by first name and initial", async () => {
    const { ctx: owner } = await newGym("Partner Gym");
    const { ctx: other } = await newGym("Other Gym");
    const asha = await member(owner, "Asha Nair");
    await member(owner, "Rahul Menon");
    await member(owner, "Hidden Person", false);
    await member(other, "Elsewhere Member");

    const found = await inGym(asha.ctx, (tx) => discoverPartners(tx, asha.ctx, ""));
    expect(found.map((f) => f.name)).toEqual(["Rahul M."]);
    expect(found[0]).toEqual({ memberId: expect.any(String), name: "Rahul M.", headline: "Mornings, strength", batch: "morning" });
    // Staff aren't members and can't use partner features.
    expect(status(await inGym(owner, (tx) => discoverPartners(tx, owner, "")).catch((e) => e))).toBe(403);
  });

  it("shares only what each person chose, and revoking takes effect at once", async () => {
    const { ctx: owner } = await newGym("Partner Gym");
    const asha = await member(owner, "Asha Nair");
    const rahul = await member(owner, "Rahul Menon");
    const hidden = await member(owner, "Quiet Person", false);

    // Invites by discovery need the other person to be discoverable; a member code works for anyone in the gym.
    expect(status(await invite(asha.ctx, { memberId: hidden.id, kind: "permanent", shares: [] }).catch((e) => e))).toBe(404);
    const link = await invite(asha.ctx, { memberId: rahul.id, kind: "permanent", shares: ["workouts", "milestones"], message: "Gym buddies?" });
    expect(status(await invite(asha.ctx, { memberCode: rahul.code, kind: "permanent", shares: [] }).catch((e) => e))).toBe(409);
    const notes = await inGym(rahul.ctx, (tx) => listNotifications(tx, rahul.ctx));
    expect(notes.items[0]?.title).toBe("Asha N. wants to be your workout partner");

    // Rahul accepts and shares nothing back.
    await respond(rahul.ctx, link.id, true, []);
    const mine = await inGym(asha.ctx, (tx) => myPartners(tx, asha.ctx));
    expect(mine.partners).toMatchObject([{ partner: { name: "Rahul M." }, iShare: ["workouts", "milestones"], theyShare: [] }]);

    await logWorkout(owner.gym.id, asha.id);
    await logWorkout(owner.gym.id, rahul.id);
    const rahulSees = await feed(rahul.ctx);
    expect(rahulSees.items.map((i) => [i.kind, i.partner])).toEqual([
      ["workout", "Asha N."],
      ["milestone", "Asha N."],
    ]);
    expect(rahulSees.items[0]).toMatchObject({ title: "Day A", completed: 4, total: 5 });
    // Weights, notes and health data never travel.
    expect(JSON.stringify(rahulSees)).not.toMatch(/private note|weightKg|healthScreening/);
    // Asha sees nothing from Rahul.
    expect((await feed(asha.ctx)).items).toEqual([]);

    // Asha stops sharing workouts: gone immediately.
    await inGym(asha.ctx, (tx) => updateShares(tx, asha.ctx, link.id, ["milestones"]));
    expect((await feed(rahul.ctx)).items.map((i) => i.kind)).toEqual(["milestone"]);

    // Cheers reach the partner.
    await inGym(rahul.ctx, (tx) => sendCheer(tx, rahul.ctx, link.id, partnerCheerSchema.parse({ emoji: "fire", message: "Nice!" })));
    expect((await feed(asha.ctx)).cheers).toMatchObject([{ from: "Rahul M.", emoji: "fire", message: "Nice!" }]);

    // Removing the partner ends sharing and cheering.
    await inGym(rahul.ctx, (tx) => endLink(tx, rahul.ctx, link.id));
    expect((await feed(rahul.ctx)).items).toEqual([]);
    expect(status(await inGym(asha.ctx, (tx) => sendCheer(tx, asha.ctx, link.id, partnerCheerSchema.parse({ emoji: "clap" }))).catch((e) => e))).toBe(409);
  });

  it("runs temporary sessions inside their window only, and expires them without touching permanent partners", async () => {
    const { ctx: owner } = await newGym("Partner Gym");
    const asha = await member(owner, "Asha Nair");
    const rahul = await member(owner, "Rahul Menon");
    const permanent = await invite(asha.ctx, { memberId: rahul.id, kind: "permanent", shares: [] });
    await respond(rahul.ctx, permanent.id, true, []);

    const now = Date.now();
    expect(partnerInviteSchema.safeParse({ memberId: rahul.id, kind: "temporary", shares: [], startsAt: new Date(now), endsAt: new Date(now + 7 * 3_600_000) }).success).toBe(false);
    expect(status(await invite(asha.ctx, { memberId: rahul.id, kind: "temporary", shares: [], startsAt: new Date(now - 7_200_000), endsAt: new Date(now - 3_600_000) }).catch((e) => e))).toBe(400);

    const session = await invite(asha.ctx, { memberId: rahul.id, kind: "temporary", shares: [], title: "Leg day", startsAt: new Date(now - 60_000), endsAt: new Date(now + 3_600_000) });
    await respond(rahul.ctx, session.id, true, ["workouts"]);
    // A workout from before the session isn't shared; one during it is.
    await logWorkout(owner.gym.id, rahul.id, new Date(now - 3 * 3_600_000));
    expect((await feed(asha.ctx)).items).toEqual([]);
    await logWorkout(owner.gym.id, rahul.id, new Date(), "B");
    expect((await feed(asha.ctx)).items.map((i) => i.kind)).toEqual(["workout"]);
    const listed = await inGym(asha.ctx, (tx) => myPartners(tx, asha.ctx));
    expect(listed.sessions.map((s) => s.session?.title)).toEqual(["Leg day"]);
    expect(listed.liveSessionIds).toEqual([session.id]);

    // The window passes: the session expires; the permanent partnership is untouched.
    await (await col("partnerLinks")).updateOne({ _id: session.id }, { $set: { "window.endsAt": new Date(now - 1000) } });
    const after = await inGym(asha.ctx, (tx) => myPartners(tx, asha.ctx));
    expect(after.sessions).toEqual([]);
    expect(after.partners.map((p) => p.id)).toEqual([permanent.id]);
    expect((await (await col("partnerLinks")).findOne({ _id: session.id }))!.status).toBe("expired");
    expect((await feed(asha.ctx)).items).toEqual([]);
  });

  it("blocks, reports to managers, and keeps other gyms out", async () => {
    const { ctx: owner } = await newGym("Partner Gym");
    const { ctx: other } = await newGym("Other Gym");
    const asha = await member(owner, "Asha Nair");
    const rahul = await member(owner, "Rahul Menon");
    await member(other, "Outside One");
    await member(other, "Outside Two");
    const outsider = await member(other, "Outside Member"); // M0003: no such code in Asha's gym

    // A member code from another gym doesn't resolve.
    expect(status(await invite(asha.ctx, { memberCode: outsider.code, kind: "permanent", shares: [] }).catch((e) => e))).toBe(404);

    const link = await invite(rahul.ctx, { memberId: asha.id, kind: "permanent", shares: ["workouts"] });
    await respond(asha.ctx, link.id, true, ["workouts"]);
    await inGym(asha.ctx, (tx) => reportMember(tx, asha.ctx, partnerReportSchema.parse({ memberId: rahul.id, reason: "harassment", details: "Kept messaging" })));

    // Reporting blocks by default: the link ends and neither can find or invite the other.
    expect((await inGym(asha.ctx, (tx) => myPartners(tx, asha.ctx))).partners).toEqual([]);
    expect(await inGym(rahul.ctx, (tx) => discoverPartners(tx, rahul.ctx, ""))).toEqual([]);
    expect(status(await invite(rahul.ctx, { memberCode: (await (await col("members")).findOne({ _id: asha.id }))!.memberCode, kind: "permanent", shares: [] }).catch((e) => e))).toBe(404);

    // Managers see and review the report; members can't.
    expect((await inGym(owner, (tx) => listNotifications(tx, owner))).items[0]?.title).toBe("A member reported another member");
    const reports = await inGym(owner, (tx) => listPartnerReports(tx, owner));
    expect(reports).toMatchObject([{ reporter: { name: "Asha Nair" }, reported: { name: "Rahul Menon" }, reason: "harassment", status: "open" }]);
    expect(status(await inGym(asha.ctx, (tx) => listPartnerReports(tx, asha.ctx)).catch((e) => e))).toBe(403);
    await inGym(owner, (tx) => reviewPartnerReport(tx, owner, reports[0]!.id, "reviewed"));
    expect((await inGym(other, (tx) => listPartnerReports(tx, other)))).toEqual([]);

    // Unblocking makes them discoverable again, but doesn't restore the old link.
    await inGym(asha.ctx, (tx) => unblockMember(tx, asha.ctx, rahul.id));
    expect((await inGym(rahul.ctx, (tx) => discoverPartners(tx, rahul.ctx, ""))).map((m) => m.name)).toEqual(["Asha N."]);
    await inGym(asha.ctx, (tx) => blockMember(tx, asha.ctx, rahul.id));
    await inGym(asha.ctx, (tx) => blockMember(tx, asha.ctx, rahul.id)); // idempotent
  });
});
