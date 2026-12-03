import { beforeEach, describe, expect, it } from "vitest";
import { addDays, todayIn } from "@/shared/dates";
import { announcementSchema } from "@/shared/schemas/announcement";
import { attendanceCorrectionSchema } from "@/shared/schemas/attendance";
import { equipmentAddSchema, equipmentReportUpdateSchema, equipmentStatusSchema } from "@/shared/schemas/equipment";
import { inGym, type GymContext } from "@/server/auth/context";
import { resolveSession } from "@/server/auth/session";
import { withScope } from "@/server/db/scope";
import { AppError } from "@/server/errors";
import { createAnnouncement, listAnnouncements, removeAnnouncement } from "@/server/modules/announcements/service";
import { checkIn, correctAttendance } from "@/server/modules/attendance/service";
import { acceptInvite } from "@/server/modules/auth/service";
import { addEquipment, joinQueue, listEquipment, listFaultReports, myQueue, reportFault, setEquipmentStatus, updateFaultReport, updateQueueEntry } from "@/server/modules/equipment/service";
import { sellMembership } from "@/server/modules/memberships/service";
import { createMember, createMemberInvite } from "@/server/modules/members/service";
import { listNotifications, setNotificationPrefs } from "@/server/modules/notifications/service";
import { createPlan } from "@/server/modules/plans/service";
import { inviteStaff } from "@/server/modules/staff/service";
import { contextFor, meta, newGym, resetDb, testDb, uniquePhone } from "../support/db";

const base = { email: null, gender: null, dateOfBirth: null, address: null, emergencyContactName: null, emergencyContactPhone: null, notes: null, joinedOn: null, assignedTrainerId: null };
const status = (e: unknown) => (e instanceof AppError ? e.status : String(e));

async function staff(owner: GymContext, role: "trainer" | "receptionist") {
  const inv = await inGym(owner, (tx) => inviteStaff(tx, owner, { fullName: `A ${role}`, phone: uniquePhone(), email: null, role, specializations: [] }));
  return contextFor((await acceptInvite({ token: inv.inviteUrl.split("/").pop()!, password: "staff-pass-1" }, null, meta)).token!);
}

async function member(owner: GymContext, name: string) {
  const m = await inGym(owner, (tx) => createMember(tx, owner, { ...base, fullName: name, phone: uniquePhone(), batch: "any" }));
  const plan = await inGym(owner, (tx) =>
    createPlan(tx, owner, { name: `Monthly ${Math.random()}`, description: null, durationUnit: "months", durationValue: 1, price: 100000, admissionFee: 0, isActive: true }),
  );
  await inGym(owner, (tx) =>
    sellMembership(tx, owner, { memberId: m!.id, planId: plan.id, startDate: null, chargeAdmission: false, discountType: "amount", discountValue: null, discountNote: null, payNow: false } as never),
  );
  const inv = await inGym(owner, (tx) => createMemberInvite(tx, owner, m!.id));
  const s = await acceptInvite({ token: inv.inviteUrl.split("/").pop()!, password: "member-pass-1" }, null, meta);
  return { id: m!.id, session: (await resolveSession(s.token!))!, ctx: await contextFor(s.token!) };
}

const titles = async (ctx: GymContext) => (await inGym(ctx, (tx) => listNotifications(tx, ctx))).items.map((n) => n.title);

describe("equipment on the floor", () => {
  beforeEach(resetDb);

  it("queues members, hands over turns, and handles faults and repairs", async () => {
    const { ctx: owner } = await newGym("Queue Gym");
    const trainer = await staff(owner, "trainer");
    const asha = await member(owner, "Asha Nair");
    const ravi = await member(owner, "Ravi Menon");
    const rack = await inGym(owner, (tx) => addEquipment(tx, owner, equipmentAddSchema.parse({ name: "Squat rack", category: "barbell", quantity: 1 })));

    // Must be checked in to queue.
    expect(status(await inGym(asha.ctx, (tx) => joinQueue(tx, asha.ctx, rack.id)).catch((e) => e))).toBe(400);
    for (const m of [asha, ravi]) await inGym(owner, (tx) => checkIn(tx, owner, { memberId: m.id, overrideReason: null }));

    expect(await inGym(asha.ctx, (tx) => joinQueue(tx, asha.ctx, rack.id))).toMatchObject({ status: "using", position: 0 });
    expect(await inGym(ravi.ctx, (tx) => joinQueue(tx, ravi.ctx, rack.id))).toMatchObject({ status: "waiting", position: 1 });
    expect(status(await inGym(ravi.ctx, (tx) => joinQueue(tx, ravi.ctx, rack.id)).catch((e) => e))).toBe(409);
    const live = (await inGym(owner, (tx) => listEquipment(tx, owner))).items.find((i) => i.id === rack.id)!;
    expect(live).toMatchObject({ liveState: "queued", using: 1, waiting: 1 });

    // Asha finishes: Ravi is told it's his turn and can start.
    const ashaEntry = (await inGym(asha.ctx, (tx) => myQueue(tx, asha.ctx)))!;
    await inGym(asha.ctx, (tx) => updateQueueEntry(tx, asha.ctx, ashaEntry.id, "finish"));
    expect(await titles(ravi.ctx)).toContain("Your turn: Squat rack is free");
    const raviEntry = (await inGym(ravi.ctx, (tx) => myQueue(tx, ravi.ctx)))!;
    expect(raviEntry).toMatchObject({ status: "waiting", position: 1, canStart: true });
    await inGym(ravi.ctx, (tx) => updateQueueEntry(tx, ravi.ctx, raviEntry.id, "start"));

    // A member reports a fault; trainers hear about it, members only see their own reports.
    const report = await inGym(asha.ctx, (tx) => reportFault(tx, asha.ctx, { equipmentId: rack.id, description: "J-hook is loose" }));
    expect(await titles(trainer)).toContain("Fault reported: Squat rack");
    expect(await inGym(ravi.ctx, (tx) => listFaultReports(tx, ravi.ctx))).toEqual([]);
    expect(status(await inGym(asha.ctx, (tx) => updateFaultReport(tx, asha.ctx, report.id, equipmentReportUpdateSchema.parse({ status: "resolved", resolution: "x" }))).catch((e) => e))).toBe(403);

    // Out of service takes Ravi off and tells him; nobody can queue.
    expect(equipmentStatusSchema.safeParse({ status: "out_of_service" }).success).toBe(false);
    await inGym(trainer, (tx) => setEquipmentStatus(tx, trainer, rack.id, equipmentStatusSchema.parse({ status: "out_of_service", reason: "J-hook loose" })));
    expect(await inGym(ravi.ctx, (tx) => myQueue(tx, ravi.ctx))).toBeNull();
    const raviNote = (await inGym(ravi.ctx, (tx) => listNotifications(tx, ravi.ctx))).items.find((n) => n.title === "Squat rack is out of service")!;
    expect(raviNote.link).toBe("/me/equipment");
    expect(status(await inGym(asha.ctx, (tx) => joinQueue(tx, asha.ctx, rack.id)).catch((e) => e))).toBe(400);

    // Resolving needs a note, tells the reporter, and stamps the service date.
    expect(status(await inGym(trainer, (tx) => updateFaultReport(tx, trainer, report.id, equipmentReportUpdateSchema.parse({ status: "resolved" }))).catch((e) => e))).toBe(400);
    await inGym(trainer, (tx) => updateFaultReport(tx, trainer, report.id, equipmentReportUpdateSchema.parse({ status: "resolved", resolution: "Tightened the J-hook" })));
    await inGym(trainer, (tx) => setEquipmentStatus(tx, trainer, rack.id, equipmentStatusSchema.parse({ status: "available" })));
    expect(await titles(asha.ctx)).toContain("Squat rack: your report was resolved");
    expect((await inGym(owner, (tx) => listEquipment(tx, owner))).items[0]).toMatchObject({ status: "available", lastServicedOn: expect.any(String) });
  });
});

describe("attendance corrections", () => {
  beforeEach(resetDb);

  it("lets managers fix a visit with an audited reason; front desk can't", async () => {
    const { ctx: owner } = await newGym("Correct Gym");
    const desk = await staff(owner, "receptionist");
    const m = await member(owner, "Late Leaver");
    const visit = await inGym(owner, (tx) => checkIn(tx, owner, { memberId: m.id, overrideReason: null }));
    const id = visit.attendanceId;

    expect(attendanceCorrectionSchema.safeParse({ reason: "Forgot" }).success).toBe(false);
    expect(attendanceCorrectionSchema.safeParse({ checkOutTime: "25:00", reason: "Forgot to scan out" }).success).toBe(false);
    const input = attendanceCorrectionSchema.parse({ checkInTime: "00:00", checkOutTime: "00:00", reason: "Forgot to scan out" });
    expect(status(await inGym(desk, (tx) => correctAttendance(tx, desk, id, input)).catch((e) => e))).toBe(403);
    await inGym(owner, (tx) => correctAttendance(tx, owner, id, input));

    const db = await testDb();
    const row = await db.collection<{ _id: string; checkOutAt: Date | null; correction?: { reason: string } }>("attendance").findOne({ _id: id });
    expect(row?.checkOutAt).toBeInstanceOf(Date);
    expect(row?.correction?.reason).toBe("Forgot to scan out");
    expect(await db.collection("auditLogs").countDocuments({ action: "attendance.correct", entityId: id })).toBe(1);
  });
});

describe("announcements", () => {
  beforeEach(resetDb);

  it("reaches the chosen audience, respects notification settings and expires", async () => {
    const { ctx: owner } = await newGym("News Gym");
    const trainer = await staff(owner, "trainer");
    const asha = await member(owner, "Asha Nair");
    const ravi = await member(owner, "Ravi Menon");
    const today = todayIn("Asia/Kolkata");
    await withScope({ userId: ravi.session.user.id }, (tx) => setNotificationPrefs(tx, ravi.session.user.id, { announcements: false }));

    const post = (ctx: GymContext, v: Record<string, unknown>) => inGym(ctx, (tx) => createAnnouncement(tx, ctx, announcementSchema.parse({ title: "Closed on Onam", body: "The gym is closed on 15 September.", ...v })));
    expect(status(await post(trainer, {}).catch((e) => e))).toBe(403);
    expect(status(await post(owner, { showUntil: addDays(today, -1) }).catch((e) => e))).toBe(400);

    const everyone = await post(owner, { showUntil: today, pinned: true });
    await post(owner, { title: "Staff meeting", body: "Friday 3 pm in the studio.", audience: "staff" });

    // Members see "everyone" posts only; staff see staff posts too.
    expect((await inGym(asha.ctx, (tx) => listAnnouncements(tx, asha.ctx))).map((a) => a.title)).toEqual(["Closed on Onam"]);
    expect((await inGym(trainer, (tx) => listAnnouncements(tx, trainer))).map((a) => a.title)).toEqual(["Closed on Onam", "Staff meeting"]);

    // Notifications: Asha gets it, Ravi turned announcements off, trainer gets both.
    expect(await titles(asha.ctx)).toContain("Closed on Onam");
    expect(await titles(ravi.ctx)).not.toContain("Closed on Onam");
    expect(await titles(trainer)).toEqual(expect.arrayContaining(["Closed on Onam", "Staff meeting"]));

    // "Show until today" lasts through the end of the gym's day, then disappears.
    const db = await testDb();
    const doc = await db.collection<{ _id: string; expiresAt: Date }>("announcements").findOne({ _id: everyone.id });
    expect(doc!.expiresAt.getTime()).toBeGreaterThan(Date.now());
    await db.collection<{ _id: string }>("announcements").updateOne({ _id: everyone.id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await inGym(asha.ctx, (tx) => listAnnouncements(tx, asha.ctx))).toEqual([]);

    await inGym(owner, (tx) => removeAnnouncement(tx, owner, everyone.id));
    expect(await db.collection("auditLogs").countDocuments({ action: "announcement.remove" })).toBe(1);
  });
});
