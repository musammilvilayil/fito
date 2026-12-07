import "server-only";
import type { z } from "zod";
import { addDays, formatDate, type ISODate } from "@/shared/dates";
import { CAN_CHECK_IN } from "@/shared/membership";
import { BOOKING_DAYS_AHEAD, WEEKDAY_NAMES, type gymClassSchema, type gymClassUpdateSchema } from "@/shared/schemas/classes";
import { weekdayIndex } from "@/shared/workout-schedule";
import { hasPermission, requirePermission, type GymContext } from "../../auth/context";
import type { Tx } from "../../db/scope";
import type { GymClassDoc } from "../../db/types";
import { badRequest, conflict, forbidden, notFound } from "../../errors";
import { audit } from "../audit";
import { zonedTime } from "../gym-time";
import { getMember, gymToday } from "../members/service";
import { notifyInGym } from "../notifications/service";

function assertStaff(ctx: GymContext) {
  if (ctx.role === "member") throw forbidden();
}

async function trainerNames(tx: Tx, ids: (string | null)[]) {
  const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (unique.length === 0) return new Map<string, string>();
  const rows = await tx.gymStaff.find({ _id: { $in: unique } }, { projection: { fullName: 1 } }).toArray();
  return new Map(rows.map((r) => [r._id, r.fullName]));
}

async function assertTrainer(tx: Tx, staffId: string | null) {
  if (!staffId) return;
  const s = await tx.gymStaff.findOne({ _id: staffId }, { projection: { status: 1 } });
  if (!s || s.status === "disabled") throw badRequest("Choose a trainer from this gym.", { fieldErrors: { trainerStaffId: "Not in this gym" } });
}

function toClass(c: GymClassDoc, trainers: Map<string, string>) {
  return {
    id: c._id,
    name: c.name,
    description: c.description,
    trainerStaffId: c.trainerStaffId,
    trainerName: c.trainerStaffId ? (trainers.get(c.trainerStaffId) ?? null) : null,
    weekday: c.weekday,
    startTime: c.startTime,
    durationMinutes: c.durationMinutes,
    capacity: c.capacity,
    location: c.location,
  };
}
export type ClassItem = ReturnType<typeof toClass>;

/** The weekly timetable (active classes), Monday first. */
export async function listTimetable(tx: Tx) {
  const rows = await tx.gymClasses.find({ active: true }).sort({ weekday: 1, startTime: 1 }).toArray();
  const trainers = await trainerNames(tx, rows.map((r) => r.trainerStaffId));
  return rows.map((r) => toClass(r, trainers));
}

/**
 * Class sessions from today for `days` days, with spots taken and (for a
 * member) their own booking. Sessions that already started are marked.
 */
export async function upcomingSessions(tx: Tx, ctx: GymContext, days = BOOKING_DAYS_AHEAD) {
  const today = gymToday(ctx);
  const until = addDays(today, days - 1);
  const classes = await listTimetable(tx);
  if (classes.length === 0) return { today, sessions: [] };
  const ids = classes.map((c) => c.id);
  const [bookings, cancellations] = [
    await tx.classBookings.find({ classId: { $in: ids }, date: { $gte: today, $lte: until }, status: "booked" }, { projection: { classId: 1, date: 1, memberId: 1 } }).toArray(),
    await tx.classCancellations.find({ classId: { $in: ids }, date: { $gte: today, $lte: until } }).toArray(),
  ];
  const now = Date.now();
  const sessions = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i);
    const wd = weekdayIndex(date);
    for (const c of classes.filter((x) => x.weekday === wd)) {
      const taken = bookings.filter((b) => b.classId === c.id && b.date === date);
      const mine = ctx.memberId ? taken.find((b) => b.memberId === ctx.memberId) : undefined;
      const cancelled = cancellations.find((x) => x.classId === c.id && x.date === date);
      const startsAt = zonedTime(date, c.startTime, ctx.gym.timezone);
      sessions.push({
        ...c,
        date,
        startsAt: startsAt.toISOString(),
        started: startsAt.getTime() <= now,
        booked: taken.length,
        spotsLeft: Math.max(0, c.capacity - taken.length),
        myBookingId: mine?._id ?? null,
        cancelled: cancelled ? { reason: cancelled.reason } : null,
      });
    }
  }
  return { today, sessions };
}
export type ClassSession = Awaited<ReturnType<typeof upcomingSessions>>["sessions"][number];

export async function createClasses(tx: Tx, ctx: GymContext, input: z.output<typeof gymClassSchema>) {
  requirePermission(ctx, "classes.manage");
  await assertTrainer(tx, input.trainerStaffId);
  if ((await tx.gymClasses.countDocuments({ active: true })) + input.weekdays.length > 150) throw badRequest("That's more than 150 weekly classes. Remove old ones first.");
  const now = new Date();
  const ids: string[] = [];
  for (const weekday of [...new Set(input.weekdays)]) {
    const row = await tx.gymClasses.insertOne({
      name: input.name,
      description: input.description,
      trainerStaffId: input.trainerStaffId,
      weekday,
      startTime: input.startTime,
      durationMinutes: input.durationMinutes,
      capacity: input.capacity,
      location: input.location,
      active: true,
      createdAt: now,
      updatedAt: now,
    });
    ids.push(row._id);
  }
  await audit(tx, ctx, "class.create", "class", ids[0]!, { name: input.name, weekdays: input.weekdays });
  return { ids };
}

export async function updateClass(tx: Tx, ctx: GymContext, classId: string, input: z.output<typeof gymClassUpdateSchema>) {
  requirePermission(ctx, "classes.manage");
  const c = await tx.gymClasses.findOne({ _id: classId, active: true });
  if (!c) throw notFound("Class not found.");
  await assertTrainer(tx, input.trainerStaffId);
  const booked = await tx.classBookings.countDocuments({ classId, date: { $gte: gymToday(ctx) }, status: "booked" });
  if (booked > 0 && (input.weekday !== c.weekday || input.startTime !== c.startTime)) {
    throw conflict("Members have booked this class. Cancel those dates first, or add a new class at the new time.");
  }
  await tx.gymClasses.updateOne(
    { _id: classId },
    {
      $set: {
        name: input.name,
        description: input.description,
        trainerStaffId: input.trainerStaffId,
        weekday: input.weekday,
        startTime: input.startTime,
        durationMinutes: input.durationMinutes,
        capacity: input.capacity,
        location: input.location,
        updatedAt: new Date(),
      },
    },
  );
  await audit(tx, ctx, "class.update", "class", classId);
  return { ok: true as const };
}

async function cancelBookingsAndNotify(tx: Tx, ctx: GymContext, c: GymClassDoc, filter: { date?: ISODate; fromDate?: ISODate }, reason: string | null) {
  const q = { classId: c._id, status: "booked" as const, ...(filter.date ? { date: filter.date } : { date: { $gte: filter.fromDate! } }) };
  const rows = await tx.classBookings.find(q, { projection: { memberId: 1, date: 1 } }).toArray();
  if (rows.length === 0) return 0;
  await tx.classBookings.updateMany(q, { $set: { status: "cancelled", cancelledBy: "class_cancelled", cancelledAt: new Date() } });
  const members = await tx.members.find({ _id: { $in: [...new Set(rows.map((r) => r.memberId))] } }, { projection: { userId: 1 } }).toArray();
  const userOf = new Map(members.map((m) => [m._id, m.userId]));
  await notifyInGym(
    tx,
    ctx.gym.id,
    rows
      .filter((r) => userOf.get(r.memberId))
      .map((r) => ({
        userId: userOf.get(r.memberId)!,
        type: "class.cancelled",
        title: `${c.name} on ${formatDate(r.date)} is cancelled`,
        body: reason ? `Reason: ${reason}. Your booking was cancelled.` : "Your booking was cancelled. Pick another class in Classes.",
        link: "/me/classes",
      })),
  );
  return rows.length;
}

/** Removes a weekly class; future bookings are cancelled and those members told. */
export async function removeClass(tx: Tx, ctx: GymContext, classId: string) {
  requirePermission(ctx, "classes.manage");
  const c = await tx.gymClasses.findOne({ _id: classId, active: true });
  if (!c) throw notFound("Class not found.");
  await tx.gymClasses.updateOne({ _id: classId }, { $set: { active: false, updatedAt: new Date() } });
  const cancelled = await cancelBookingsAndNotify(tx, ctx, c, { fromDate: gymToday(ctx) }, "the class was removed from the timetable");
  await audit(tx, ctx, "class.remove", "class", classId, { cancelledBookings: cancelled });
  return { cancelledBookings: cancelled };
}

/** Skips one date of a weekly class (holiday, trainer away). */
export async function cancelClassDate(tx: Tx, ctx: GymContext, classId: string, date: ISODate, reason: string | null) {
  requirePermission(ctx, "classes.manage");
  const c = await tx.gymClasses.findOne({ _id: classId, active: true });
  if (!c) throw notFound("Class not found.");
  if (weekdayIndex(date) !== c.weekday) throw badRequest(`This class runs on ${WEEKDAY_NAMES[c.weekday]}s.`);
  if (date < gymToday(ctx)) throw badRequest("That date has passed.");
  if (await tx.classCancellations.findOne({ classId, date })) throw conflict("That date is already cancelled.");
  await tx.classCancellations.insertOne({ classId, date, reason, createdAt: new Date() });
  const cancelled = await cancelBookingsAndNotify(tx, ctx, c, { date }, reason);
  await audit(tx, ctx, "class.cancel_date", "class", classId, { date, cancelledBookings: cancelled });
  return { cancelledBookings: cancelled };
}

/** Who booked one session (staff). */
export async function classRoster(tx: Tx, ctx: GymContext, classId: string, date: ISODate) {
  assertStaff(ctx);
  const c = await tx.gymClasses.findOne({ _id: classId });
  if (!c) throw notFound("Class not found.");
  const rows = await tx.classBookings.find({ classId, date, status: "booked" }).sort({ createdAt: 1 }).toArray();
  const members = new Map(
    (await tx.members.find({ _id: { $in: rows.map((r) => r.memberId) } }, { projection: { fullName: 1, memberCode: 1, phone: 1 } }).toArray()).map((m) => [m._id, m]),
  );
  return {
    name: c.name,
    date,
    capacity: c.capacity,
    canSeePhones: hasPermission(ctx, "members.view_all"),
    people: rows.map((r) => ({
      bookingId: r._id,
      memberId: r.memberId,
      fullName: members.get(r.memberId)?.fullName ?? "Member",
      memberCode: members.get(r.memberId)?.memberCode ?? "",
      phone: hasPermission(ctx, "members.view_all") ? (members.get(r.memberId)?.phone ?? null) : null,
    })),
  };
}

/** A member books a place in one session. */
export async function bookClass(tx: Tx, ctx: GymContext, classId: string, date: ISODate) {
  const memberId = ctx.memberId;
  if (!memberId) throw forbidden("Only members book classes.");
  const member = await getMember(tx, ctx, memberId);
  if (!CAN_CHECK_IN.has(member.standing)) throw badRequest("You need an active membership to book classes. Renew first.");
  const today = gymToday(ctx);
  if (date < today || date > addDays(today, BOOKING_DAYS_AHEAD - 1)) throw badRequest(`You can book up to ${BOOKING_DAYS_AHEAD} days ahead.`);
  const c = await tx.gymClasses.findOne({ _id: classId, active: true });
  if (!c || weekdayIndex(date) !== c.weekday) throw notFound("That class doesn't run on that day.");
  if (await tx.classCancellations.findOne({ classId, date })) throw conflict("This class is cancelled on that day.");
  if (zonedTime(date, c.startTime, ctx.gym.timezone).getTime() <= Date.now()) throw badRequest("This class has already started.");
  const existing = await tx.classBookings.findOne({ classId, date, memberId, status: "booked" });
  if (existing) return { id: existing._id, alreadyBooked: true };
  const taken = await tx.classBookings.countDocuments({ classId, date, status: "booked" });
  if (taken >= c.capacity) throw conflict("This class is full.");
  // One class at a time: no overlapping bookings the same day.
  const sameDay = await tx.classBookings.find({ memberId, date, status: "booked" }, { projection: { classId: 1 } }).toArray();
  if (sameDay.length) {
    const others = await tx.gymClasses.find({ _id: { $in: sameDay.map((b) => b.classId) } }, { projection: { startTime: 1, durationMinutes: 1, name: 1 } }).toArray();
    const start = toMinutes(c.startTime);
    const clash = others.find((o) => start < toMinutes(o.startTime) + o.durationMinutes && toMinutes(o.startTime) < start + c.durationMinutes);
    if (clash) throw conflict(`You're already booked into ${clash.name} at that time.`);
  }
  const row = await tx.classBookings.insertOne({ classId, memberId, date, status: "booked", cancelledBy: null, createdAt: new Date(), cancelledAt: null });
  await audit(tx, ctx, "class.book", "class", classId, { date });
  return { id: row._id, alreadyBooked: false };
}

/** A member cancels their own booking before the class starts. */
export async function cancelBooking(tx: Tx, ctx: GymContext, bookingId: string) {
  const memberId = ctx.memberId;
  if (!memberId) throw forbidden();
  const b = await tx.classBookings.findOne({ _id: bookingId, memberId, status: "booked" });
  if (!b) throw notFound("Booking not found.");
  const c = await tx.gymClasses.findOne({ _id: b.classId });
  if (c && zonedTime(b.date, c.startTime, ctx.gym.timezone).getTime() <= Date.now()) throw badRequest("This class has already started.");
  await tx.classBookings.updateOne({ _id: bookingId }, { $set: { status: "cancelled", cancelledBy: "member", cancelledAt: new Date() } });
  await audit(tx, ctx, "class.unbook", "class", b.classId, { date: b.date });
  return { ok: true as const };
}

function toMinutes(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return h * 60 + m;
}
