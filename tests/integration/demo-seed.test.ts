import { beforeAll, describe, expect, it } from "vitest";
import { inGym, type GymContext } from "@/server/auth/context";
import { login } from "@/server/modules/auth/service";
import { createMember } from "@/server/modules/members/service";
import { duesTotal } from "@/server/modules/payments/service";
import { getMemberOverview } from "@/server/modules/reports/dashboard";
import { activePlanFor } from "@/server/modules/workouts/service";
import { addDays } from "@/shared/dates";
import { DESK_EMAIL, MEMBER_EMAIL, OWNER_EMAIL, seedDemo } from "../../scripts/demo-seed";
import { STAFF_ROLES } from "@/shared/permissions";
import { localDateOf, localHourOf } from "@/server/modules/gym-time";
import { contextFor, meta, newGym, resetDb, testDb, uniquePhone } from "../support/db";

const opts = () => ({ name: "Test Demo Gym", owner: "Arun Kumar", password: "demo1234" });
// Untyped direct access for assertions.
const col = async (name: string) => (await testDb()).collection<Record<string, any>>(name);
const countBy = async (name: string, field: string, gymId: string) =>
  Object.fromEntries(
    (await (await col(name)).aggregate([{ $match: { gymId } }, { $group: { _id: `$${field}`, n: { $sum: 1 } } }]).toArray()).map((r) => [r._id, r.n]),
  ) as Record<string, number>;

describe("demo data seed", () => {
  let first: Awaited<ReturnType<typeof seedDemo>>;
  let realGym: GymContext;
  let owner: GymContext;

  beforeAll(async () => {
    await resetDb();
    realGym = (await newGym("Real Customer Gym")).ctx;
    await inGym(realGym, (tx) =>
      createMember(tx, realGym, { fullName: "Real Person", phone: uniquePhone(), email: null, gender: null, dateOfBirth: null, address: null, emergencyContactName: null, emergencyContactPhone: null, notes: null, joinedOn: null, assignedTrainerId: null }),
    );
    first = await seedDemo(opts());
    owner = await contextFor((await login({ identifier: OWNER_EMAIL, password: "demo1234" }, meta)).token);
  }, 120_000);

  it("creates one flagged demo gym with an owner, a trainer, a front desk and 100 members", async () => {
    expect(first.counts.members).toBe(100);
    expect(owner.gym.id).toBe(first.gymId);
    expect(owner.gym.settings.demo).toBe(true);
    const staff = await (await col("gymStaff")).find({ gymId: first.gymId }).toArray();
    const order = (r: string) => STAFF_ROLES.indexOf(r as never);
    expect(staff.map((r) => r.role).sort((a, b) => order(a) - order(b))).toEqual(["owner", "trainer", "receptionist"]);
    expect(first.counts.memberships).toBeGreaterThan(150);
    expect(first.counts.checkins).toBeGreaterThan(1500);
    expect(first.counts.plans).toBe(28);
  });

  it("leaves a realistic mix of members, dues and plans", async () => {
    const o = await inGym(owner, (tx) => getMemberOverview(tx, owner));
    expect(o.active).toBeGreaterThanOrEqual(70);
    expect(o.expiring).toBeGreaterThan(0);
    expect(o.expired).toBeGreaterThan(0);
    expect(o.noMembership).toBeGreaterThan(0);
    expect((await countBy("members", "status", first.gymId)).inactive).toBe(2);
    expect(await (await col("memberships")).countDocuments({ gymId: first.gymId, frozenSince: { $ne: null } })).toBe(3);
    const dues = await inGym(owner, (tx) => duesTotal(tx, owner));
    expect(dues.outstanding).toBeGreaterThan(0);
    expect(await countBy("workoutPlans", "status", first.gymId)).toEqual({ active: 25, pending_review: 3 });
  });

  it("only records check-ins in the past, on days with a valid, unfrozen membership", async () => {
    const visits = await (await col("attendance")).find({ gymId: first.gymId }).toArray();
    const memberships = await (await col("memberships")).find({ gymId: first.gymId, state: "active" }).toArray();
    const now = new Date();
    const bad = visits.filter(
      (a) =>
        a.checkInAt > now ||
        localDateOf(a.checkInAt, "Asia/Kolkata") !== a.checkInDate ||
        (a.checkOutAt && a.checkOutAt <= a.checkInAt) ||
        !memberships.some(
          (m) => m.memberId === a.memberId && m.startDate <= a.checkInDate && a.checkInDate <= m.endDate && (!m.frozenSince || a.checkInDate < m.frozenSince),
        ),
    );
    expect(bad).toHaveLength(0);
    const last = visits.map((v) => v.checkInDate as string).sort().at(-1);
    // Up to today, or yesterday when this runs before the gym opens (it opens at 5 am).
    expect([first.today, addDays(first.today, -1)]).toContain(last);
  });

  it("keeps morning-batch members in the morning and evening-batch members in the evening", async () => {
    const n = await countBy("members", "batch", first.gymId);
    expect(n.morning).toBeGreaterThan(30);
    expect(n.evening).toBeGreaterThan(20);
    expect(n.any).toBeGreaterThan(0);
    const batchOf = new Map((await (await col("members")).find({ gymId: first.gymId }).toArray()).map((m) => [m._id, m.batch]));
    const visits = await (await col("attendance")).find({ gymId: first.gymId }).toArray();
    const minutes = (d: Date) => {
      const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d).split(":").map(Number);
      return h! * 60 + m!;
    };
    const outside = visits.filter((a) => {
      const t = minutes(a.checkInAt);
      const batch = batchOf.get(a.memberId);
      return (batch === "morning" && (t < 5 * 60 || t > 11 * 60)) || (batch === "evening" && (t < 16 * 60 || t > 22 * 60));
    });
    expect(outside).toHaveLength(0);
    expect(visits.every((v) => v.checkInHour === localHourOf(v.checkInAt, "Asia/Kolkata"))).toBe(true);
    const past = visits.filter((v) => v.checkInDate < first.today);
    expect(past.filter((v) => v.checkOutAt !== null).length / past.length).toBeGreaterThan(0.75);
    const equipment = await (await col("gymEquipment")).find({ gymId: first.gymId }).toArray();
    expect(equipment.length).toBeGreaterThan(30);
    expect(equipment.reduce((sum, e) => sum + e.quantity, 0)).toBeGreaterThan(200);
    const desk = await login({ identifier: DESK_EMAIL, password: "demo1234" }, { ...meta, ip: "desk-login" });
    expect((await contextFor(desk.token)).role).toBe("receptionist");
  });

  it("numbers receipts per financial year, in payment order, without gaps", async () => {
    const rows = await (await col("payments")).find({ gymId: first.gymId }).sort({ paidAt: 1, createdAt: 1 }).toArray();
    const byYear = new Map<string, number[]>();
    for (const r of rows) {
      const [, year, seq] = /^DEMO\/(\d{4}-\d{2})\/(\d{4})$/.exec(r.receiptNumber)!;
      byYear.set(year!, [...(byYear.get(year!) ?? []), Number(seq)]);
    }
    for (const seqs of byYear.values()) expect(seqs).toEqual(seqs.map((_, i) => i + 1));
  });

  it("gives the demo member an app login with a plan, workouts and weigh-ins", async () => {
    const session = await login({ identifier: MEMBER_EMAIL, password: "demo1234" }, meta);
    const member = await contextFor(session.token);
    expect(member.role).toBe("member");
    const plan = await inGym(member, (tx) => activePlanFor(tx, member, member.memberId!));
    expect(plan?.plan.status).toBe("active");
    expect(await (await col("workoutLogs")).countDocuments({ memberId: member.memberId })).toBeGreaterThanOrEqual(5);
    expect(await (await col("progressEntries")).countDocuments({ memberId: member.memberId })).toBeGreaterThanOrEqual(2);
  });

  it("replaces itself when run again and never touches other gyms", async () => {
    const again = await seedDemo(opts());
    expect(again.replaced).toBe(true);
    expect(again.gymId).not.toBe(first.gymId);
    const demoGyms = await (await col("gyms")).find({ "settings.demo": true }).toArray();
    expect(demoGyms.map((r) => r._id)).toEqual([again.gymId]);
    expect(await (await col("users")).countDocuments({ email: /^demo\..*@example\.com$/ })).toBe(4);
    expect(await (await col("members")).countDocuments({ gymId: realGym.gym.id })).toBe(1);
    // Nothing from the first demo gym is left behind.
    expect(await (await col("attendance")).countDocuments({ gymId: first.gymId })).toBe(0);
  }, 120_000);
});
