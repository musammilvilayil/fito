import "server-only";
import type { z } from "zod";
import { addDays, diffDays, formatDate, type ISODate } from "@/shared/dates";
import { BATCH_LABELS, batchHoursLabel, batchHoursOf, inBatch, timeIn } from "@/shared/batches";
import { CAN_CHECK_IN, STANDING_LABELS, type MemberStanding } from "@/shared/membership";
import { parseQrPayload, type checkInSchema } from "@/shared/schemas/attendance";
import { hasPermission, requirePermission, type GymContext } from "../../auth/context";
import { escapeRegex, type Tx } from "../../db/scope";
import type { AttendanceDoc } from "../../db/types";
import { AppError, badRequest, forbidden, notFound, uniqueViolation } from "../../errors";
import { audit } from "../audit";
import { getMember, gymToday } from "../members/service";
import { maybeAlertCapacity } from "./crowd";
import { duesForMember, localHourOf } from "../payments/service";

export type CheckInResult = {
  status: "checked_in";
  attendanceId: string;
  checkInAt: Date;
  overridden: boolean;
  /** Set when the member came outside their batch and the gym only warns. */
  batchNote: string | null;
  member: {
    id: string;
    fullName: string;
    memberCode: string;
    planName: string | null;
    validUntil: string | null;
    daysLeft: number | null;
    standing: MemberStanding;
    duePaise: number;
  };
};

/** Error with the member attached, so the scanner can show who was refused and why. */
export class CheckInRefused extends AppError {
  constructor(code: string, message: string, member?: { id: string; fullName: string; memberCode: string; standing: MemberStanding }) {
    super(code === "already_checked_in" ? 409 : 422, code, message, member ? { member } : undefined);
  }
}

async function findMemberId(tx: Tx, ctx: GymContext, input: z.output<typeof checkInSchema>): Promise<string> {
  if (input.memberId) return input.memberId;
  const token = parseQrPayload(input.qr ?? "");
  if (!token) throw new CheckInRefused("invalid_qr", "This isn't a FITO member QR code.");
  const m = await tx.members.findOne({ qrToken: token }, { projection: { _id: 1 } });
  // A code from another gym, or an old (regenerated) code, is not found.
  if (!m) throw new CheckInRefused("unknown_qr", "QR code not recognised. It may be from another gym or replaced by a newer code.");
  return m._id;
}

/**
 * Checks a member in by QR code or by hand. Allowed only with an active
 * membership (owners/managers may override with a reason) and once per day.
 */
export async function checkIn(tx: Tx, ctx: GymContext, input: z.output<typeof checkInSchema>): Promise<CheckInResult> {
  requirePermission(ctx, "attendance.record");
  const memberId = await findMemberId(tx, ctx, input);
  return recordCheckIn(tx, ctx, memberId, { method: input.qr ? "qr" : "manual", overrideReason: input.overrideReason ?? null, self: false });
}

/** A member checks themself in by scanning the gym's entrance QR. Same rules, no override. */
export async function selfCheckIn(tx: Tx, ctx: GymContext): Promise<CheckInResult> {
  if (!ctx.memberId) throw forbidden("Only members can check themselves in.");
  return recordCheckIn(tx, ctx, ctx.memberId, { method: "qr", overrideReason: null, self: true });
}

async function recordCheckIn(
  tx: Tx,
  ctx: GymContext,
  memberId: string,
  opts: { method: "qr" | "manual"; overrideReason: string | null; self: boolean },
): Promise<CheckInResult> {
  const input = { overrideReason: opts.overrideReason };
  const member = await getMember(tx, ctx, memberId).catch(() => {
    throw new CheckInRefused("unknown_member", "Member not found.");
  });
  const brief = { id: member.id, fullName: member.fullName, memberCode: member.memberCode, standing: member.standing };
  const who = opts.self ? "You" : member.fullName;

  let overridden = false;
  if (!CAN_CHECK_IN.has(member.standing)) {
    if (member.standing === "inactive") throw new CheckInRefused("inactive", `${who} ${opts.self ? "are" : "is"} deactivated. Please speak to the front desk.`, brief);
    const reason =
      member.standing === "frozen"
        ? "Membership is frozen."
        : member.standing === "upcoming"
          ? `Membership starts on ${member.current ? formatDate(member.current.startDate) : "a later date"}.`
          : member.standing === "expired"
            ? `Membership expired on ${member.current ? formatDate(member.current.validUntil) : "an earlier date"}.`
            : "No membership.";
    if (opts.self) throw new CheckInRefused(`not_allowed_${member.standing}`, `${STANDING_LABELS[member.standing]}: ${reason} Please see the front desk.`, brief);
    if (!input.overrideReason) throw new CheckInRefused(`not_allowed_${member.standing}`, `${STANDING_LABELS[member.standing]}: ${reason}`, brief);
    if (!hasPermission(ctx, "attendance.override")) throw forbidden("Only the owner or a manager can let someone in without an active membership.");
    overridden = true;
  }

  // Morning/evening batches.
  let batchNote: string | null = null;
  const policy = ctx.gym.settings.batchPolicy ?? "warn";
  if (policy !== "off" && member.batch !== "any") {
    const hours = batchHoursOf(ctx.gym.settings);
    if (!inBatch(member.batch, timeIn(ctx.gym.timezone), hours)) {
      const note = `${opts.self ? "Your" : `${member.fullName}'s`} batch is ${BATCH_LABELS[member.batch].toLowerCase()} (${batchHoursLabel(member.batch, hours)}).`;
      if (policy === "enforce") {
        if (opts.self) throw new CheckInRefused("outside_batch", `${note} Please come during your batch, or ask the front desk.`, brief);
        if (!input.overrideReason) throw new CheckInRefused("outside_batch", `Outside batch: ${note}`, brief);
        if (!hasPermission(ctx, "attendance.override")) throw forbidden("Only the owner or a manager can let someone in outside their batch.");
        overridden = true;
      } else {
        batchNote = `Outside batch: ${note}`;
      }
    }
  }

  const today = gymToday(ctx);
  const alreadyIn = async () => {
    const existing = await tx.attendance.findOne({ memberId: member.id, checkInDate: today }, { projection: { checkInAt: 1 } });
    return existing?.checkInAt ?? null;
  };
  const refuseDuplicate = (at: Date | null): never => {
    const time = at?.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: ctx.gym.timezone });
    throw new CheckInRefused("already_checked_in", `${opts.self ? "You" : member.fullName} already checked in today${time ? ` at ${time}` : ""}.`, brief);
  };
  const earlier = await alreadyIn();
  if (earlier) refuseDuplicate(earlier);

  let row: AttendanceDoc;
  try {
    const now = new Date();
    row = await tx.attendance.insertOne({
      memberId: member.id,
      checkInAt: now,
      checkInDate: today,
      checkInHour: localHourOf(now, ctx.gym.timezone),
      checkOutAt: null,
      method: opts.method,
      overrideReason: overridden ? input.overrideReason : null,
      recordedByUserId: ctx.user.id,
      selfScan: opts.self,
      createdAt: now,
    });
  } catch (err) {
    // Two scans at the same instant: the unique index lets only one through.
    // (The transaction is aborted now, so don't query again.)
    if (uniqueViolation(err) === "attendance_member_day_key") refuseDuplicate(null);
    throw err;
  }
  if (overridden) await audit(tx, ctx, "attendance.override", "attendance", row._id, { reason: input.overrideReason });
  await maybeAlertCapacity(tx, ctx);
  const daysLeft = member.current ? diffDays(today, member.current.validUntil) : null;
  return {
    status: "checked_in",
    attendanceId: row._id,
    checkInAt: row.checkInAt,
    overridden,
    batchNote,
    member: {
      ...brief,
      planName: member.current?.planName ?? null,
      validUntil: member.current?.validUntil ?? null,
      daysLeft,
      duePaise: hasPermission(ctx, "payments.view") || opts.self ? await duesForMember(tx, ctx, member.id) : 0,
    },
  };
}

/** A member checks themself out by scanning the gym's exit QR. */
export async function selfCheckOut(tx: Tx, ctx: GymContext) {
  if (!ctx.memberId) throw forbidden("Only members can check themselves out.");
  const today = gymToday(ctx);
  const visit = await tx.attendance.findOne({ memberId: ctx.memberId, checkInDate: today });
  if (!visit) throw new CheckInRefused("not_checked_in", "You haven't checked in today. Scan the entrance code when you arrive.");
  if (visit.checkOutAt) {
    return { status: "already_checked_out" as const, checkInAt: visit.checkInAt, checkOutAt: visit.checkOutAt, minutes: minutesBetween(visit.checkInAt, visit.checkOutAt) };
  }
  const row = await tx.attendance.findOneAndUpdate({ _id: visit._id }, { $set: { checkOutAt: new Date() } });
  return { status: "checked_out" as const, checkInAt: row!.checkInAt, checkOutAt: row!.checkOutAt!, minutes: minutesBetween(row!.checkInAt, row!.checkOutAt!) };
}

const minutesBetween = (a: Date, b: Date) => Math.max(0, Math.round((b.getTime() - a.getTime()) / 60_000));

export async function checkOut(tx: Tx, ctx: GymContext, attendanceId: string) {
  requirePermission(ctx, "attendance.record");
  const r = await tx.attendance.updateOne({ _id: attendanceId, checkOutAt: null }, { $set: { checkOutAt: new Date() } });
  if (r.matchedCount === 0) throw badRequest("Already checked out, or not found.");
}

/** Removes a check-in recorded by mistake (owner/manager), with an audit entry. */
export async function deleteCheckIn(tx: Tx, ctx: GymContext, attendanceId: string) {
  requirePermission(ctx, "attendance.override");
  const row = await tx.attendance.findOneAndDelete({ _id: attendanceId });
  if (!row) throw notFound("Check-in not found.");
  await audit(tx, ctx, "attendance.delete", "attendance", attendanceId, { memberId: row.memberId, date: row.checkInDate });
}

/**
 * Staff correct a visit's times (a forgotten check-out, a scan at the wrong
 * time). The reason is required and audited; occupancy estimates use the
 * corrected times.
 */
export async function correctAttendance(
  tx: Tx,
  ctx: GymContext,
  attendanceId: string,
  input: { checkInTime: string | null; checkOutTime: string | null; reason: string },
) {
  requirePermission(ctx, "attendance.override");
  const row = await tx.attendance.byId(attendanceId);
  if (!row) throw notFound("Check-in not found.");
  const tz = ctx.gym.timezone;
  const at = (time: string) => zonedInstant(row.checkInDate, time, tz);
  const checkInAt = input.checkInTime ? at(input.checkInTime) : row.checkInAt;
  const checkOutAt = input.checkOutTime ? at(input.checkOutTime) : row.checkOutAt;
  if (checkOutAt && checkOutAt < checkInAt) throw badRequest("Check-out can't be before check-in.", { fieldErrors: { checkOutTime: "Before check-in" } });
  if (checkOutAt && checkOutAt.getTime() > Date.now() + 60_000) throw badRequest("Check-out can't be in the future.", { fieldErrors: { checkOutTime: "In the future" } });
  await tx.attendance.updateOne(
    { _id: attendanceId },
    {
      $set: {
        checkInAt,
        checkInHour: localHourOf(checkInAt, tz),
        checkOutAt,
        autoClosed: false,
        correction: { reason: input.reason, byUserId: ctx.user.id, at: new Date() },
      },
    },
  );
  await audit(tx, ctx, "attendance.correct", "attendance", attendanceId, {
    reason: input.reason,
    before: { checkInAt: row.checkInAt, checkOutAt: row.checkOutAt },
    after: { checkInAt, checkOutAt },
  });
}

/** UTC instant for "HH:MM" on a gym-local date. */
function zonedInstant(date: ISODate, time: string, timeZone: string): Date {
  const guess = new Date(`${date}T${time}:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(guess);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asLocal = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return new Date(guess.getTime() - (asLocal - guess.getTime()));
}

/**
 * Stale-session reconciliation. Members forget to scan out, so visits still
 * open after twice the gym's typical session length are closed at
 * check-in + session length and marked as estimated (autoClosed). Runs
 * before occupancy is read, so the estimate never counts yesterday's crowd.
 */
export async function reconcileStaleVisits(tx: Tx, ctx: GymContext) {
  const minutes = ctx.gym.settings.sessionMinutes ?? 90;
  const cutoff = new Date(Date.now() - 2 * minutes * 60_000);
  const stale = await tx.attendance.find({ checkOutAt: null, checkInAt: { $lt: cutoff } }, { projection: { checkInAt: 1 } }).limit(500).toArray();
  for (const v of stale) {
    await tx.attendance.updateOne(
      { _id: v._id, checkOutAt: null },
      { $set: { checkOutAt: new Date(v.checkInAt.getTime() + minutes * 60_000), autoClosed: true } },
    );
  }
  return stale.length;
}

function assertCanView(ctx: GymContext) {
  if (!hasPermission(ctx, "attendance.view") && !hasPermission(ctx, "attendance.record")) throw forbidden();
}

/** Trainers only see attendance for their assigned members. */
async function memberScope(tx: Tx, ctx: GymContext): Promise<Record<string, unknown>> {
  if (hasPermission(ctx, "members.view_all") || hasPermission(ctx, "attendance.record")) return {};
  const ids = await tx.members.distinct("_id", { assignedTrainerId: ctx.staffId ?? "00000000-0000-0000-0000-000000000000" });
  return { memberId: { $in: ids } };
}

export async function listDay(tx: Tx, ctx: GymContext, date: ISODate) {
  assertCanView(ctx);
  const rows = await tx.attendance.find({ checkInDate: date, ...(await memberScope(tx, ctx)) }).sort({ checkInAt: -1 }).toArray();
  const members = new Map(
    (await tx.members.find({ _id: { $in: rows.map((r) => r.memberId) } }, { projection: { fullName: 1, memberCode: 1 } }).toArray()).map((m) => [m._id, m]),
  );
  const staff = await staffNames(tx, rows.map((r) => r.recordedByUserId));
  return rows.map((r) => ({
    id: r._id,
    memberId: r.memberId,
    fullName: members.get(r.memberId)?.fullName ?? "",
    memberCode: members.get(r.memberId)?.memberCode ?? "",
    checkInAt: r.checkInAt,
    checkOutAt: r.checkOutAt,
    method: r.method,
    overrideReason: r.overrideReason,
    recordedBy: r.recordedByUserId ? (staff.get(r.recordedByUserId) ?? null) : null,
    /** The member scanned the entrance code themselves. */
    selfScan: r.selfScan === true,
    autoClosed: r.autoClosed === true,
    correction: r.correction ? { reason: r.correction.reason, at: r.correction.at } : null,
  }));
}

async function staffNames(tx: Tx, userIds: (string | null)[]) {
  const ids = [...new Set(userIds.filter((x): x is string => Boolean(x)))];
  if (!ids.length) return new Map<string, string>();
  const rows = await tx.gymStaff.find({ userId: { $in: ids } }, { projection: { userId: 1, fullName: 1 } }).toArray();
  return new Map(rows.map((r) => [r.userId!, r.fullName]));
}

/** People probably inside: checked in today, not checked out, within the typical visit length. */
/** Open visits from the last typical session length (across midnight too: a 23:50 check-in is still inside at 00:10). */
export async function insideNow(tx: Tx, ctx: GymContext) {
  const minutes = ctx.gym.settings.sessionMinutes ?? 90;
  return tx.attendance.countDocuments({
    checkOutAt: null,
    checkInAt: { $gt: new Date(Date.now() - minutes * 60_000) },
  });
}

export async function attendanceSummary(tx: Tx, ctx: GymContext) {
  assertCanView(ctx);
  const today = gymToday(ctx);
  const scope = await memberScope(tx, ctx);
  const rows = await tx.attendance
    .aggregate<{ _id: ISODate; n: number }>([
      { $match: { checkInDate: { $gte: addDays(today, -7) }, ...scope } },
      { $group: { _id: "$checkInDate", n: { $sum: 1 } } },
    ])
    .toArray();
  const by = new Map(rows.map((r) => [r._id, r.n]));
  let last7 = 0;
  for (let i = 1; i <= 7; i++) last7 += by.get(addDays(today, -i)) ?? 0;
  return {
    today: by.get(today) ?? 0,
    yesterday: by.get(addDays(today, -1)) ?? 0,
    avg7: Math.round((last7 / 7) * 10) / 10,
    insideNow: await insideNow(tx, ctx),
  };
}

export async function dailyCounts(tx: Tx, ctx: GymContext, from: ISODate, to: ISODate) {
  assertCanView(ctx);
  const rows = await tx.attendance
    .aggregate<{ _id: ISODate; n: number }>([
      { $match: { checkInDate: { $gte: from, $lte: to } } },
      { $group: { _id: "$checkInDate", n: { $sum: 1 } } },
    ])
    .toArray();
  const by = new Map(rows.map((r) => [r._id, r.n]));
  const out: { day: ISODate; count: number }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push({ day: d, count: by.get(d) ?? 0 });
  return out;
}

/** Check-ins by hour of day (gym local time) over a range: when the gym is busiest. */
export async function hourlyCounts(tx: Tx, ctx: GymContext, from: ISODate, to: ISODate) {
  assertCanView(ctx);
  const rows = await tx.attendance
    .aggregate<{ _id: number; n: number }>([
      { $match: { checkInDate: { $gte: from, $lte: to } } },
      { $group: { _id: "$checkInHour", n: { $sum: 1 } } },
    ])
    .toArray();
  const byHour = new Map(rows.map((r) => [r._id, r.n]));
  return Array.from({ length: 24 }, (_, hour) => ({ hour, count: byHour.get(hour) ?? 0 }));
}

/** A member's visits, this month's count and their current weekly streak. */
export async function memberAttendance(tx: Tx, ctx: GymContext, memberId: string, limit = 60) {
  if (ctx.memberId !== memberId) {
    assertCanView(ctx);
    await getMember(tx, ctx, memberId);
  }
  const visits = (
    await tx.attendance
      .find({ memberId }, { projection: { checkInDate: 1, checkInAt: 1, checkOutAt: 1, method: 1 } })
      .sort({ checkInDate: -1 })
      .limit(limit)
      .toArray()
  ).map((v) => ({ id: v._id, date: v.checkInDate, checkInAt: v.checkInAt, checkOutAt: v.checkOutAt, method: v.method }));
  const today = gymToday(ctx);
  const monthStart = `${today.slice(0, 8)}01`;
  const thisMonth = await tx.attendance.countDocuments({ memberId, checkInDate: { $gte: monthStart } });
  const last30 = await tx.attendance.countDocuments({ memberId, checkInDate: { $gte: addDays(today, -29) } });
  const total = await tx.attendance.countDocuments({ memberId });
  const dates = new Set(visits.map((v) => v.date));
  // Consecutive days ending today (or yesterday, if they haven't come in yet today).
  let streak = 0;
  let cursor = dates.has(today) ? today : addDays(today, -1);
  while (dates.has(cursor)) {
    streak++;
    cursor = addDays(cursor, -1);
  }
  return { visits, thisMonth, last30, total, streak, lastVisit: visits[0]?.date ?? null };
}

/** Members to manually check in: active members matching a search. */
export async function searchForCheckIn(tx: Tx, ctx: GymContext, q: string) {
  requirePermission(ctx, "attendance.record");
  const like = new RegExp(escapeRegex(q), "i");
  const digits = /^[\d\s+()-]+$/.test(q) ? q.replace(/\D/g, "") : "";
  const or: Record<string, unknown>[] = [{ fullName: like }, { memberCode: like }];
  if (digits.length >= 3) or.push({ phone: new RegExp(escapeRegex(digits)) });
  const rows = await tx.members
    .find({ status: "active", $or: or }, { projection: { fullName: 1, memberCode: 1, phone: 1 } })
    .sort({ fullName: 1 })
    .limit(8)
    .toArray();
  return rows.map((r) => ({ id: r._id, fullName: r.fullName, memberCode: r.memberCode, phone: r.phone }));
}
