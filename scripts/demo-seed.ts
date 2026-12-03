/**
 * DEMO DATA for sales demos. Never use it to create real data.
 *
 * One clearly marked demo gym (settings.demo = true) with an owner, one
 * trainer and 100 fictional members, plus about two months of history:
 * memberships, renewals, payments with receipts, dues, freezes, check-ins,
 * workout plans, workout logs and weigh-ins. Business records go through
 * FITO's own services (same rules and receipt numbering as the app); only
 * high-volume history (check-ins, workout logs, weigh-ins) is inserted
 * directly. Dates are relative to the day it runs. Running it again replaces
 * the previous demo gym; gyms without the demo flag are never touched.
 *
 * Run it with `npm run db:seed-demo` (see scripts/seed-demo.ts).
 */
import { randomUUID } from "node:crypto";
import { inGym, resolveGymContext } from "../src/server/auth/context";
import { resolveSession } from "../src/server/auth/session";
import { mongoDb } from "../src/server/db/mongo";
import type { AttendanceDoc, ProgressEntryDoc, WorkoutLogDoc } from "../src/server/db/types";
import { localHourOf } from "../src/server/modules/gym-time";
import { registerGymOwner, acceptInvite } from "../src/server/modules/auth/service";
import { addEquipment } from "../src/server/modules/equipment/service";
import { updateGymProfile, updateGymSettings } from "../src/server/modules/gyms/service";
import { createMember, createMemberInvite, setMemberStatus } from "../src/server/modules/members/service";
import { freezeMembership, sellMembership } from "../src/server/modules/memberships/service";
import { recordPayment } from "../src/server/modules/payments/service";
import { createPlan } from "../src/server/modules/plans/service";
import { inviteStaff } from "../src/server/modules/staff/service";
import { approvePlan, generatePlan, recordClearance, saveHealthScreening, updateFitnessProfile } from "../src/server/modules/workouts/service";
import { addDays, diffDays, todayIn } from "../src/shared/dates";
import { periodEnd } from "../src/shared/membership";
import { registerSchema } from "../src/shared/schemas/auth";
import { freezeSchema, planSchema, recordPaymentSchema, sellMembershipSchema } from "../src/shared/schemas/billing";
import { equipmentAddSchema } from "../src/shared/schemas/equipment";
import { gymProfileSchema, gymSettingsSchema, staffInviteSchema } from "../src/shared/schemas/gym";
import { memberCreateSchema } from "../src/shared/schemas/member";
import { fitnessProfileSchema } from "../src/shared/schemas/workout";
import { deleteGyms, deleteOrphanUsers } from "./lib/db-tasks";

export const OWNER_EMAIL = "demo.owner@example.com";
export const TRAINER_EMAIL = "demo.trainer@example.com";
export const MEMBER_EMAIL = "demo.member@example.com";
export const DESK_EMAIL = "demo.desk@example.com";
const DAYS = 60;

/** A mid-size Kochi gym's floor: catalogue keys and how many of each. */
const DEMO_EQUIPMENT: [string, number][] = [
  ["treadmill", 6], ["elliptical", 2], ["upright-bike", 3], ["spin-bike", 4], ["rowing-machine", 1], ["stair-climber", 1],
  ["dumbbells", 24], ["dumbbell-rack", 2], ["olympic-barbell", 4], ["fixed-barbells", 10], ["ez-bar", 2], ["olympic-plates", 60], ["kettlebells", 8], ["medicine-balls", 4],
  ["flat-bench", 4], ["adjustable-bench", 6], ["incline-bench-press", 1], ["decline-bench", 1], ["power-rack", 2], ["smith-machine", 1], ["preacher-bench", 1], ["dip-station", 1], ["pull-up-bar", 2],
  ["chest-press", 1], ["pec-deck", 1], ["shoulder-press", 1], ["lat-pulldown", 2], ["seated-row", 1], ["t-bar-row", 1],
  ["leg-press", 1], ["hack-squat", 1], ["leg-extension", 1], ["seated-leg-curl", 1], ["standing-calf", 1], ["hip-abductor", 1],
  ["cable-crossover", 1], ["functional-trainer", 1], ["battle-ropes", 1], ["plyo-boxes", 3],
  ["resistance-bands", 10], ["stability-balls", 4], ["foam-rollers", 6], ["yoga-mats", 15], ["cable-attachments", 12], ["weighing-scale", 1],
];

/* ------------------------------------------------------------ randomness */

// Fixed seed: the same people and patterns every run; only dates move.
let seed = 20261115;
function rand() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
const chance = (p: number) => rand() < p;
function weighted<T>(pairs: [T, number][]): T {
  const total = pairs.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [v, w] of pairs) if ((r -= w) <= 0) return v;
  return pairs[pairs.length - 1]![0];
}

const MALE = ["Arjun", "Rahul", "Vishnu", "Akhil", "Anand", "Nikhil", "Sreejith", "Abhijith", "Jithin", "Arun", "Midhun", "Sanjay", "Gokul", "Harikrishnan", "Sachin", "Jishnu", "Amal", "Adarsh", "Aswin", "Basil", "Jobin", "Tony", "Kevin", "Albin", "Ebin", "Fahad", "Shameer", "Ajmal", "Irfan", "Rinshad", "Faisal", "Nithin", "Vivek", "Deepak", "Rohit", "Manu", "Sarath", "Bibin", "Shinto", "Alan", "Joel", "Sidharth", "Anoop", "Rejith", "Hashim"];
const FEMALE = ["Anjali", "Aparna", "Lakshmi", "Meera", "Nisha", "Athira", "Aswathy", "Divya", "Gopika", "Keerthana", "Sneha", "Sruthi", "Ann Mary", "Neethu", "Reshma", "Fathima", "Shabna", "Hiba", "Ayisha", "Riya", "Anu", "Devika", "Nimisha", "Parvathy", "Ancy", "Jincy", "Merin", "Sona", "Haritha", "Amrutha"];
const SURNAMES = ["Nair", "Menon", "Pillai", "Kurup", "Varghese", "Thomas", "Mathew", "Joseph", "Kurian", "George", "Jacob", "Abraham", "Babu", "Krishnan", "Das", "Raj", "Rahman", "Basheer", "Ali", "Hameed", "Ashraf", "Panicker", "Warrier", "Antony", "Sebastian", "Philip", "Chacko", "Prakash", "Mohan", "Suresh"];
const AREAS = ["Kakkanad", "Edappally", "Palarivattom", "Vyttila", "Kaloor", "Kadavanthra", "Thrikkakara", "Aluva", "Tripunithura", "Panampilly Nagar", "Elamakkara", "Vennala"];

type PlanKey = "monthly" | "quarterly" | "half" | "annual" | "student";
const PLANS: Record<PlanKey, { name: string; months: number; price: string; admission: string }> = {
  monthly: { name: "Monthly", months: 1, price: "1200", admission: "500" },
  quarterly: { name: "Quarterly", months: 3, price: "3300", admission: "500" },
  half: { name: "Half-yearly", months: 6, price: "6000", admission: "500" },
  annual: { name: "Annual", months: 12, price: "10500", admission: "0" },
  student: { name: "Student Monthly", months: 1, price: "900", admission: "300" },
};
const PRICE_PAISE = (k: PlanKey) => Number(PLANS[k].price) * 100;
const ADMISSION_PAISE = (k: PlanKey) => Number(PLANS[k].admission) * 100;

export type DemoOptions = { name: string; owner: string; password: string };

export async function seedDemo(opts: DemoOptions) {
  seed = 20261115;
  // Direct database access for clean-up and bulk history (no request scope).
  const db = await mongoDb();
  const TZ = "Asia/Kolkata";
  const today = todayIn(TZ);
  const windowStart = addDays(today, -DAYS);
  const meta = { ip: `demo-seed-${Date.now()}`, userAgent: "fito-demo-seed" };
  const contextFor = async (token: string) => {
    const session = await resolveSession(token);
    const r = session ? await resolveGymContext(session) : null;
    if (!r || r.kind !== "ok") throw new Error("Could not open the demo gym");
    return r.ctx;
  };

  {
  /* ----- 1. remove the previous demo gym (only gyms flagged as demo) */
  const oldIds = (await db.collection<{ _id: string }>("gyms").find({ "settings.demo": true }, { projection: { _id: 1 } }).toArray()).map((g) => g._id);
  const userIds = oldIds.length
    ? [
        ...(await db.collection("gymStaff").distinct("userId", { gymId: { $in: oldIds }, userId: { $type: "string" } })),
        ...(await db.collection("members").distinct("userId", { gymId: { $in: oldIds }, userId: { $type: "string" } })),
      ]
    : [];
  await deleteGyms(db, oldIds);
  // Only delete accounts that don't belong to any other gym.
  await deleteOrphanUsers(db, { ids: userIds as string[], emails: [OWNER_EMAIL, TRAINER_EMAIL, MEMBER_EMAIL, DESK_EMAIL] });

  /* ----- 2. gym, owner, settings, trainer, plans */
  const reg = await registerGymOwner(
    registerSchema.parse({
      fullName: opts.owner,
      email: OWNER_EMAIL,
      phone: "9000000001",
      password: opts.password,
      gymName: opts.name,
      city: "Kochi",
      accessCode: process.env.SIGNUP_ACCESS_CODE ?? null,
    }),
    meta,
  );
  let owner = await contextFor(reg.token!);
  const gymId = owner.gym.id;
  // Flag it first, so a failed run is still cleaned up next time.
  await db.collection("gyms").updateOne({ _id: gymId as never }, { $set: { "settings.demo": true } });

  await inGym(owner, (tx) =>
    updateGymProfile(
      tx,
      owner,
      gymProfileSchema.parse({
        name: opts.name,
        phone: "9000000001",
        email: OWNER_EMAIL,
        addressLine: "2nd Floor, Metro Pillar 512, NH 66",
        city: "Kochi",
        state: "Kerala",
        pincode: "682024",
        gstin: null,
        receiptPrefix: "DEMO",
      }),
    ),
  );
  await inGym(owner, (tx) =>
    updateGymSettings(
      tx,
      owner,
      gymSettingsSchema.parse({
        expiringSoonDays: 7,
        sessionMinutes: 90,
        openingHours: "Mon–Sat 5:00–22:00 · Sun 6:00–11:00",
        morningStart: "05:00",
        morningEnd: "11:00",
        eveningStart: "16:00",
        eveningEnd: "22:00",
        batchPolicy: "warn",
        crowdCapacity: 35,
      }),
    ),
  );
  owner = await contextFor(reg.token!);

  const invite = await inGym(owner, (tx) =>
    inviteStaff(tx, owner, staffInviteSchema.parse({ fullName: "Vishnu Prasad", email: TRAINER_EMAIL, phone: "9000000002", role: "trainer", specializations: ["Strength", "Weight loss", "Mobility"] })),
  );
  const trainerSession = await acceptInvite({ token: invite.inviteUrl.split("/").pop()!, password: opts.password }, null, meta);
  const trainer = await contextFor(trainerSession.token!);
  const deskInvite = await inGym(owner, (tx) =>
    inviteStaff(tx, owner, staffInviteSchema.parse({ fullName: "Sneha Joseph", email: DESK_EMAIL, phone: "9000000003", role: "receptionist", specializations: [] })),
  );
  const desk = await contextFor((await acceptInvite({ token: deskInvite.inviteUrl.split("/").pop()!, password: opts.password }, null, meta)).token!);

  // The equipment on the floor (this also sets which exercises workout plans may use).
  for (const [catalogKey, quantity] of DEMO_EQUIPMENT) {
    await inGym(owner, (tx) => addEquipment(tx, owner, equipmentAddSchema.parse({ catalogKey, quantity })));
  }
  owner = await contextFor(reg.token!);

  const plans = {} as Record<PlanKey, string>;
  for (const key of Object.keys(PLANS) as PlanKey[]) {
    const p = PLANS[key];
    const row = await inGym(owner, (tx) =>
      createPlan(tx, owner, planSchema.parse({ name: p.name, description: null, durationUnit: "months", durationValue: p.months, price: p.price, admissionFee: p.admission, isActive: true })),
    );
    plans[key] = row.id;
  }

  /* ----- 3. people */
  type Person = {
    i: number;
    name: string;
    gender: "male" | "female";
    phone: string;
    plan: PlanKey;
    joinedOn: string;
    kind: "existing" | "new" | "enquiry";
    churnAfter: string | null;
    deactivate: boolean;
    freeze: boolean;
    fading: boolean;
    perWeek: number;
    slot: "morning" | "evening" | "midday";
    batch: "morning" | "evening" | "any";
    trainer: boolean;
    id?: string;
  };
  const used = new Set<string>();
  const people: Person[] = [];
  for (let i = 0; i < 100; i++) {
    const gender = chance(0.64) ? "male" : "female";
    let name = "";
    do name = `${pick(gender === "male" ? MALE : FEMALE)} ${pick(SURNAMES)}`;
    while (used.has(name));
    used.add(name);
    const kind = i < 60 ? "existing" : i < 96 ? "new" : "enquiry";
    const plan = weighted<PlanKey>([["monthly", 45], ["quarterly", 22], ["half", 10], ["annual", 8], ["student", 15]]);
    const joinedOn = kind === "existing" ? addDays(windowStart, -int(20, 400)) : kind === "new" ? addDays(windowStart, int(1, DAYS - 1)) : addDays(today, -int(0, 12));
    const churn = (kind === "existing" && i % 6 === 0) || (kind === "new" && i % 9 === 0);
    people.push({
      i,
      name,
      gender,
      phone: `90000${String(10001 + i)}`,
      plan,
      joinedOn,
      kind,
      churnAfter: churn ? addDays(windowStart, int(0, DAYS - 20)) : null,
      deactivate: kind === "existing" && (i === 6 || i === 36),
      freeze: kind === "existing" && (i === 10 || i === 25 || i === 47),
      fading: kind === "existing" && [3, 14, 21, 29, 41, 53].includes(i),
      perWeek: weighted([[2, 15], [3, 30], [4, 25], [5, 20], [6, 10]]),
      slot: weighted([["morning", 55], ["evening", 40], ["midday", 5]]),
      batch: "any",
      trainer: i % 5 !== 4 && kind !== "enquiry" && people.filter((p) => p.trainer).length < 40,
    });
  }
  // Batches follow when people train: most morning people are in the morning
  // batch, most evening people in the evening batch, the rest come any time.
  // (Drawn after the people, so names and plans stay the same as before batches existed.)
  for (const p of people) p.batch = p.slot === "midday" || chance(0.12) ? "any" : p.slot;
  // The member whose app is shown in demos: coached, regular, with a plan.
  const demoMember = people.find((p) => p.kind === "new" && p.gender === "female" && p.plan === "quarterly" && !p.churnAfter) ?? people[70]!;
  Object.assign(demoMember, { trainer: true, perWeek: 4, slot: "morning", batch: "morning", joinedOn: addDays(windowStart, 8) });

  // Members are created oldest first, so member codes follow join order.
  for (const p of [...people].sort((a, b) => (a.joinedOn < b.joinedOn ? -1 : 1))) {
    const age = int(18, 52);
    const row = await inGym(owner, (tx) =>
      createMember(
        tx,
        owner,
        memberCreateSchema.parse({
          fullName: p.name,
          phone: p.phone,
          email: p === demoMember ? MEMBER_EMAIL : null,
          gender: p.gender,
          dateOfBirth: addDays(today, -(age * 365 + int(0, 364))),
          address: `${pick(AREAS)}, Kochi`,
          emergencyContactName: chance(0.5) ? `${pick(p.gender === "male" ? FEMALE : MALE)} ${p.name.split(" ").pop()}` : null,
          emergencyContactPhone: null,
          notes: p.fading ? "Hasn't been coming lately — call to check in." : chance(0.08) ? pick(["Prefers the morning slot.", "Interested in personal training.", "Referred by a friend."]) : null,
          joinedOn: p.joinedOn,
          assignedTrainerId: p.trainer ? trainer.staffId : null,
          batch: p.batch,
        }),
      ),
    );
    p.id = row.id;
  }
  // The demo member gets an app login, so the member app can be shown too.
  const memberInvite = await inGym(owner, (tx) => createMemberInvite(tx, owner, demoMember.id!));
  await acceptInvite({ token: memberInvite.inviteUrl.split("/").pop()!, password: opts.password }, null, meta);

  /* ----- 4. memberships and payments, in date order (receipts stay sequential) */
  type Event = { date: string; run: () => Promise<void> };
  const events: Event[] = [];
  const methods: ["upi" | "cash" | "card", number][] = [["upi", 60], ["cash", 32], ["card", 8]];
  for (const p of people) {
    if (p.kind === "enquiry") continue;
    const durMonths = PLANS[p.plan].months;
    let start = p.joinedOn;
    let first = true;
    for (;;) {
      const end = periodEnd(start, "months", durMonths);
      const saleStart = start;
      const isFirst = first;
      const total = PRICE_PAISE(p.plan) + (isFirst ? ADMISSION_PAISE(p.plan) : 0);
      const discount = durMonths >= 3 && chance(0.15) ? pick([20000, 30000, 50000]) : 0;
      const due = total - discount;
      const partial = chance(0.12);
      const firstPay = partial ? Math.max(50000, Math.round((due * (0.5 + rand() * 0.2)) / 10000) * 10000) : due;
      const payDate = isFirst ? saleStart : addDays(saleStart, -int(0, 2)) > today ? today : addDays(saleStart, -int(0, 2));
      const method = weighted(methods);
      const holder: { membershipId?: string } = {};
      events.push({
        date: payDate,
        run: async () => {
          const sale = await inGym(owner, (tx) =>
            sellMembership(
              tx,
              owner,
              sellMembershipSchema.parse({
                memberId: p.id,
                planId: plans[p.plan],
                startDate: saleStart,
                chargeAdmission: isFirst && ADMISSION_PAISE(p.plan) > 0,
                discountType: "amount",
                discountValue: discount ? String(discount / 100) : null,
                discountNote: discount ? pick(["Festival offer", "Referral discount", "Couple discount"]) : null,
                payNow: false,
              }),
            ),
          );
          holder.membershipId = sale.membership.id;
          await inGym(owner, (tx) =>
            recordPayment(
              tx,
              owner,
              recordPaymentSchema.parse({
                memberId: p.id,
                membershipId: sale.membership.id,
                amount: String(firstPay / 100),
                method,
                reference: method === "upi" ? `UPI${int(100000000, 999999999)}` : null,
                notes: null,
                paidOn: payDate,
              }),
            ),
          );
        },
      });
      // Most balances are settled a week or two later; recent ones stay due.
      const settleOn = addDays(saleStart, int(6, 16));
      if (partial && settleOn <= today && chance(0.6)) {
        events.push({
          date: settleOn,
          run: async () => {
            await inGym(owner, (tx) =>
              recordPayment(
                tx,
                owner,
                recordPaymentSchema.parse({ memberId: p.id, membershipId: holder.membershipId, amount: String((due - firstPay) / 100), method: weighted(methods), reference: null, notes: "Balance", paidOn: settleOn }),
              ),
            );
          },
        });
      }
      first = false;
      if (end >= today) break;
      if (p.churnAfter && end >= p.churnAfter) break;
      const next = addDays(end, 1 + (chance(0.35) ? int(1, 5) : 0));
      if (next > today) break;
      start = next;
    }
  }
  events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const e of events) await e.run();

  // Freezes on a few current memberships, and two members who left.
  const freezeReasons = ["Travelling to Dubai for work", "Recovering from a minor surgery", "University exams"];
  for (const p of people.filter((x) => x.freeze)) {
    const cur = await db
      .collection<{ _id: string; startDate: string }>("memberships")
      .findOne({ gymId, memberId: p.id, startDate: { $lte: today }, endDate: { $gte: today } }, { sort: { startDate: -1 } });
    if (!cur) continue;
    const from = [addDays(today, -int(4, 18)), cur.startDate].sort().pop()!;
    await inGym(owner, (tx) => freezeMembership(tx, owner, cur._id, freezeSchema.parse({ startDate: from, reason: freezeReasons.shift() })));
  }
  for (const p of people.filter((x) => x.deactivate)) {
    await inGym(owner, (tx) => setMemberStatus(tx, owner, p.id!, "inactive"));
    await db.collection("members").updateOne({ _id: p.id as never }, { $set: { notes: "Moved to Bengaluru for work." } });
  }

  /* ----- 5. check-ins over the last 60 days */
  const ms = await db
    .collection<{ memberId: string; startDate: string; endDate: string; frozenSince: string | null }>("memberships")
    .find({ gymId, state: "active" })
    .toArray();
  const periods = new Map<string, { s: string; e: string; f: string | null }[]>();
  for (const r of ms) periods.set(r.memberId, [...(periods.get(r.memberId) ?? []), { s: r.startDate, e: r.endDate, f: r.frozenSince }]);
  const ownerUserId = owner.user.id;
  const memberUserId = (await db.collection<{ userId: string }>("members").findOne({ _id: demoMember.id as never }))!.userId;
  const now = new Date();
  const visits: AttendanceDoc[] = [];
  const visitDays = new Map<string, string[]>();
  const at = (date: string, minutes: number) => new Date(`${date}T${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}:00+05:30`);
  for (const p of people) {
    if (p.kind === "enquiry") continue;
    const lastFading = p.fading ? addDays(today, -int(16, 30)) : null;
    for (let d = windowStart; d <= today; d = addDays(d, 1)) {
      const valid = (periods.get(p.id!) ?? []).some((x) => x.s <= d && d <= x.e && !(x.f && d >= x.f));
      if (!valid || (lastFading && d > lastFading)) continue;
      const weekday = new Date(`${d}T00:00:00Z`).getUTCDay();
      // Sundays are mornings only (6–11), so evening-batch members skip them.
      if (weekday === 0 && p.batch === "evening") continue;
      let prob = p.perWeek / 6.3;
      if (weekday === 0) prob *= 0.35;
      if (diffDays(p.joinedOn, d) < 21 && p.kind === "new") prob *= 1.15;
      if (p.churnAfter && d >= addDays(p.churnAfter, -21)) prob *= 0.5;
      if (!chance(Math.min(prob, 0.95))) continue;
      const base = weekday === 0 ? 7 * 60 : p.slot === "morning" ? 6 * 60 + 20 : p.slot === "evening" ? 18 * 60 + 15 : 11 * 60 + 30;
      const minutes = Math.max(weekday === 0 ? 6 * 60 + 5 : 5 * 60 + 5, Math.min(21 * 60 + 15, base + int(-70, 110)));
      const inAt = at(d, minutes);
      if (inAt > now) continue;
      const stay = int(45, 110);
      const outAt = new Date(inAt.getTime() + stay * 60_000);
      const selfScan = p === demoMember;
      const checkedOut = outAt < now && (selfScan || chance(0.85));
      visits.push({
        _id: randomUUID(),
        gymId,
        memberId: p.id!,
        checkInAt: inAt,
        checkInDate: d,
        checkInHour: localHourOf(inAt, TZ),
        checkOutAt: checkedOut ? outAt : null,
        method: selfScan || chance(0.86) ? "qr" : "manual",
        overrideReason: null,
        recordedByUserId: selfScan ? memberUserId : chance(0.8) ? desk.user.id : ownerUserId,
        selfScan,
        createdAt: inAt,
      });
      visitDays.set(p.id!, [...(visitDays.get(p.id!) ?? []), d]);
    }
  }
  for (let i = 0; i < visits.length; i += 1000) await db.collection<AttendanceDoc>("attendance").insertMany(visits.slice(i, i + 1000));

  /* ----- 6. fitness profiles, workout plans, logs and weigh-ins */
  const goals = ["weight_loss", "muscle_gain", "general_fitness", "strength", "body_recomposition", "endurance"] as const;
  const coached = [demoMember, ...people.filter((p) => p !== demoMember && p.trainer && !p.deactivate && !p.churnAfter)];
  const withPlans = coached.slice(0, 25);
  const pending = coached.slice(25, 28);
  const goalOf = new Map<string, (typeof goals)[number]>();
  for (const p of [...withPlans, ...pending]) {
    const goal = pick(goals);
    goalOf.set(p.id!, goal);
    const tags = p.i % 11 === 0 ? ["knee"] : p.i % 13 === 0 ? ["lower_back"] : [];
    await inGym(trainer, (tx) =>
      updateFitnessProfile(
        tx,
        trainer,
        p.id!,
        fitnessProfileSchema.parse({
          fitnessGoal: goal,
          experienceLevel: weighted([["beginner", 55], ["intermediate", 35], ["advanced", 10]]),
          trainingDaysPerWeek: Math.min(6, Math.max(3, p.perWeek)),
          sessionMinutes: pick([45, 60, 60, 75]),
          exercisePreferences: chance(0.3) ? pick(["Likes free weights", "Prefers machines", "Enjoys cardio"]) : null,
          limitations: tags.length ? (tags[0] === "knee" ? "Old knee injury from football" : "Occasional lower back stiffness") : null,
          limitationTags: tags,
        }),
      ),
    );
    const answers = { heartCondition: false, chestPain: false, dizziness: false, boneOrJointProblem: tags.length > 0, bloodPressureMedication: false, pregnant: false, otherReason: false };
    await inGym(trainer, (tx) => saveHealthScreening(tx, trainer, p.id!, answers));
    if (tags.length) await inGym(trainer, (tx) => recordClearance(tx, trainer, p.id!, "Doctor's note seen; avoid heavy loading of the affected joint."));
  }
  const planDates = new Map<string, string>();
  for (const p of withPlans) {
    const g = await generatePlan(trainer, { memberId: p.id!, mode: "template", instructions: null });
    await inGym(trainer, (tx) => approvePlan(tx, trainer, g.planId, { acknowledgeWarnings: true }));
    const approved = p === demoMember ? addDays(p.joinedOn, 3) : [addDays(today, -int(10, 45)), p.joinedOn].sort().pop()!;
    planDates.set(p.id!, approved);
    const ts = at(approved, 19 * 60 + int(0, 120));
    await db.collection("workoutPlans").updateOne({ _id: g.planId as never }, { $set: { createdAt: ts, updatedAt: ts, approvedAt: ts } });
    await db.collection("workoutPlanVersions").updateMany({ planId: g.planId }, { $set: { createdAt: ts } });
  }
  for (const p of pending) {
    const g = await generatePlan(trainer, { memberId: p.id!, mode: "template", instructions: null });
    const ts = at(addDays(today, -int(1, 3)), 18 * 60 + int(0, 180));
    await db.collection("workoutPlans").updateOne({ _id: g.planId as never }, { $set: { createdAt: ts, updatedAt: ts } });
    await db.collection("workoutPlanVersions").updateMany({ planId: g.planId }, { $set: { createdAt: ts } });
  }

  // Workout logs on gym days after the plan was approved.
  const activePlans = await db
    .collection<{ _id: string; memberId: string; currentVersion: number }>("workoutPlans")
    .find({ gymId, status: "active" })
    .toArray();
  const logs: WorkoutLogDoc[] = [];
  for (const plan of activePlans) {
    const version = await db.collection<{ content: { days?: unknown[] } }>("workoutPlanVersions").findOne({ gymId, planId: plan._id, version: plan.currentVersion });
    const days = (version?.content.days ?? []) as { key: string; exercises: { exerciseId: string; reps: string }[] }[];
    if (!days.length) continue;
    let next = 0;
    for (const d of visitDays.get(plan.memberId) ?? []) {
      if (d < (planDates.get(plan.memberId) ?? today) || !chance(0.75)) continue;
      const day = days[next++ % days.length]!;
      const entries = day.exercises.map((e) => ({
        exerciseId: e.exerciseId,
        done: chance(0.88),
        weightKg: /s|sec|min/i.test(e.reps) || chance(0.35) ? null : pick([5, 7.5, 10, 12.5, 15, 20, 25, 30, 40, 50]),
      }));
      const loggedAt = at(d, 20 * 60);
      logs.push({
        _id: randomUUID(),
        gymId,
        memberId: plan.memberId,
        planId: plan._id,
        planVersion: plan.currentVersion,
        dayKey: day.key,
        performedOn: d,
        entries,
        completedExercises: entries.filter((e) => e.done).length,
        totalExercises: entries.length,
        difficulty: int(2, 4),
        notes: chance(0.15) ? pick(["Felt strong today", "Short on time", "Shoulder a bit tight", "New personal best!"]) : null,
        createdAt: loggedAt,
        updatedAt: loggedAt,
      });
    }
  }
  for (let i = 0; i < logs.length; i += 1000) await db.collection<WorkoutLogDoc>("workoutLogs").insertMany(logs.slice(i, i + 1000));

  // Weigh-ins every two weeks for coached members.
  const progress: ProgressEntryDoc[] = [];
  for (const p of coached) {
    const goal = goalOf.get(p.id!) ?? "general_fitness";
    let weight = p.gender === "male" ? int(62, 96) : int(48, 80);
    const trend = goal === "weight_loss" ? -0.6 : goal === "muscle_gain" ? 0.35 : goal === "body_recomposition" ? -0.25 : -0.1;
    let waist = p.gender === "male" ? int(80, 102) : int(68, 92);
    for (let d = [windowStart, p.joinedOn].sort().pop()!; d <= today; d = addDays(d, 14)) {
      progress.push({
        _id: randomUUID(),
        gymId,
        memberId: p.id!,
        recordedOn: d,
        weightKg: Math.round((weight + (rand() - 0.5) * 0.6) * 10) / 10,
        bodyFatPct: null,
        measurements: chance(0.5) ? { waistCm: Math.round(waist) } : null,
        notes: null,
        recordedByUserId: trainer.user.id,
        createdAt: at(d, 8 * 60),
      });
      weight += trend + (rand() - 0.5) * 0.3;
      waist += trend * 0.6;
    }
  }
  for (let i = 0; i < progress.length; i += 1000) await db.collection<ProgressEntryDoc>("progressEntries").insertMany(progress.slice(i, i + 1000));

  /* ----- 7. tidy timestamps, notifications and sessions */
  const minutesAfter = (date: string, fromMinutes: number, spread: number) => at(date, fromMinutes + Math.floor(rand() * spread));
  for (const m of await db.collection<{ _id: string; joinedOn: string }>("members").find({ gymId }, { projection: { joinedOn: 1 } }).toArray()) {
    await db.collection<{ _id: string }>("members").updateOne({ _id: m._id }, { $set: { createdAt: minutesAfter(m.joinedOn, 10 * 60, 8 * 60) } });
  }
  for (const m of await db.collection<{ _id: string; startDate: string }>("memberships").find({ gymId }, { projection: { startDate: 1 } }).toArray()) {
    await db.collection<{ _id: string }>("memberships").updateOne({ _id: m._id }, { $set: { createdAt: minutesAfter(m.startDate, 9 * 60, 10 * 60) } });
  }
  // Keep only the latest few notifications unread.
  const latest = (await db.collection<{ _id: string }>("notifications").find({ gymId }).sort({ createdAt: -1 }).limit(4).project({ _id: 1 }).toArray()).map((n) => n._id);
  await db.collection("notifications").updateMany({ gymId, _id: { $nin: latest }, readAt: null }, { $set: { readAt: new Date() } });
  const people_ = [
    ...(await db.collection("gymStaff").distinct("userId", { gymId, userId: { $type: "string" } })),
    ...(await db.collection("members").distinct("userId", { gymId, userId: { $type: "string" } })),
  ];
  await db.collection("sessions").deleteMany({ userId: { $in: people_ } });

  const count = (name: string) => db.collection(name).countDocuments({ gymId });
  const c = {
    members: await count("members"),
    memberships: await count("memberships"),
    payments: await count("payments"),
    checkins: await count("attendance"),
    plans: await count("workoutPlans"),
    logs: await count("workoutLogs"),
    weighins: await count("progressEntries"),
  };
  return {
    gymId,
    replaced: oldIds.length > 0,
    name: opts.name,
    today,
    days: DAYS,
    demoMemberName: demoMember.name,
    logins: { owner: OWNER_EMAIL, trainer: TRAINER_EMAIL, desk: DESK_EMAIL, member: MEMBER_EMAIL },
    counts: c,
  };
  }
}
