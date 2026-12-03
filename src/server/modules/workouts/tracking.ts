import "server-only";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { addDays, type ISODate } from "@/shared/dates";
import type { progressEntrySchema, workoutLogSchema } from "@/shared/schemas/workout";
import type { GymContext } from "../../auth/context";
import { withId, type Tx } from "../../db/scope";
import type { ProgressEntryDoc } from "../../db/types";
import { badRequest, notFound } from "../../errors";
import { audit } from "../audit";
import { getMember, gymToday } from "../members/service";
import { assertCanCoach, currentContent, loadPlan } from "./service";

/**
 * Workout logs and body progress. Members record their own; staff who coach
 * the member (assigned trainer, or managers/owners) can read and add too.
 */

const LOG_BACKFILL_DAYS = 7;
const PROGRESS_BACKFILL_DAYS = 365;

function checkDate(value: ISODate | null, today: ISODate, backDays: number, label: string): ISODate {
  const date = value ?? today;
  if (date > today) throw badRequest(`${label} can't be in the future.`);
  if (date < addDays(today, -backDays)) throw badRequest(`${label} can only be up to ${backDays} days ago.`);
  return date;
}

export async function logWorkout(tx: Tx, ctx: GymContext, memberId: string, input: z.output<typeof workoutLogSchema>) {
  const member = await getMember(tx, ctx, memberId);
  assertCanCoach(ctx, member);
  const plan = await loadPlan(tx, ctx, input.planId);
  if (plan.memberId !== memberId || plan.status !== "active") throw notFound("Active workout plan not found.");

  const content = await currentContent(tx, plan.id, plan.currentVersion);
  const day = content.days.find((d) => d.key === input.dayKey);
  if (!day) throw badRequest("That workout day isn't in the plan.");
  const planned = new Set(day.exercises.map((e) => e.exerciseId));
  const entries = input.entries.filter((e) => planned.has(e.exerciseId));
  if (entries.length !== input.entries.length) throw badRequest("Some exercises aren't part of this workout day.");

  const today = gymToday(ctx);
  const performedOn = checkDate(input.performedOn, today, LOG_BACKFILL_DAYS, "Workout date");
  const values = {
    planVersion: plan.currentVersion,
    entries,
    completedExercises: entries.filter((e) => e.done).length,
    totalExercises: day.exercises.length,
    difficulty: input.difficulty ?? null,
    notes: input.notes,
    updatedAt: new Date(),
  };
  // Logging the same day twice updates that log.
  const row = await tx.workoutLogs.findOneAndUpdate(
    { memberId, planId: plan.id, dayKey: day.key, performedOn },
    { $set: values, $setOnInsert: { _id: randomUUID(), createdAt: new Date() } },
    { upsert: true },
  );
  await audit(tx, ctx, "workout.logged", "member", memberId, { planId: plan.id, dayKey: day.key, performedOn });
  return withId(row!);
}

export async function listWorkoutLogs(tx: Tx, ctx: GymContext, memberId: string, limit = 30) {
  const member = await getMember(tx, ctx, memberId);
  assertCanCoach(ctx, member);
  const rows = await tx.workoutLogs.find({ memberId }).sort({ performedOn: -1, createdAt: -1 }).limit(limit).toArray();
  const planNames = new Map(
    (await tx.workoutPlans.find({ _id: { $in: [...new Set(rows.map((r) => r.planId))] } }, { projection: { name: 1 } }).toArray()).map((p) => [p._id, p.name]),
  );
  const today = gymToday(ctx);
  const last7Days = await tx.workoutLogs.countDocuments({ memberId, completedExercises: { $gt: 0 }, performedOn: { $gte: addDays(today, -6) } });
  const logs = rows.map((r) => ({
    id: r._id,
    planId: r.planId,
    planName: planNames.get(r.planId) ?? "Workout plan",
    dayKey: r.dayKey,
    performedOn: r.performedOn,
    entries: r.entries as z.output<typeof workoutLogSchema>["entries"],
    completedExercises: r.completedExercises,
    totalExercises: r.totalExercises,
    difficulty: r.difficulty,
    notes: r.notes,
  }));
  return { logs, last7Days };
}

const MEASUREMENT_KEYS = ["waistCm", "chestCm", "hipsCm", "armCm", "thighCm"] as const;

export async function addProgressEntry(tx: Tx, ctx: GymContext, memberId: string, input: z.output<typeof progressEntrySchema>) {
  const member = await getMember(tx, ctx, memberId);
  assertCanCoach(ctx, member);
  const recordedOn = checkDate(input.recordedOn, gymToday(ctx), PROGRESS_BACKFILL_DAYS, "Date");
  const measurements = Object.fromEntries(MEASUREMENT_KEYS.filter((k) => input[k] !== null).map((k) => [k, input[k] as number]));
  const row = await tx.progressEntries.insertOne({
    memberId,
    recordedOn,
    weightKg: input.weightKg,
    bodyFatPct: input.bodyFatPct,
    measurements: Object.keys(measurements).length ? measurements : null,
    notes: input.notes,
    recordedByUserId: ctx.user.id,
    createdAt: new Date(),
  });
  await audit(tx, ctx, "progress.added", "member", memberId, { recordedOn });
  return toProgress(row);
}

function toProgress(r: ProgressEntryDoc) {
  return {
    id: r._id,
    recordedOn: r.recordedOn,
    weightKg: r.weightKg,
    bodyFatPct: r.bodyFatPct,
    measurements: (r.measurements ?? {}) as Partial<Record<(typeof MEASUREMENT_KEYS)[number], number>>,
    notes: r.notes,
    recordedByUserId: r.recordedByUserId,
  };
}
export type ProgressPoint = ReturnType<typeof toProgress>;

export async function listProgress(tx: Tx, ctx: GymContext, memberId: string, sinceDays = 365) {
  const member = await getMember(tx, ctx, memberId);
  assertCanCoach(ctx, member);
  const rows = await tx.progressEntries
    .find({ memberId, recordedOn: { $gte: addDays(gymToday(ctx), -sinceDays) } })
    .sort({ recordedOn: 1, createdAt: 1 })
    .toArray();
  return rows.map(toProgress);
}

export async function deleteProgressEntry(tx: Tx, ctx: GymContext, entryId: string) {
  const row = await tx.progressEntries.byId(entryId);
  if (!row) throw notFound("Entry not found.");
  const member = await getMember(tx, ctx, row.memberId).catch(() => null);
  if (!member) throw notFound("Entry not found.");
  assertCanCoach(ctx, member);
  await tx.progressEntries.deleteOne({ _id: entryId });
  await audit(tx, ctx, "progress.deleted", "member", row.memberId, { recordedOn: row.recordedOn });
}
