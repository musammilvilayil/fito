import "server-only";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { deriveRiskTags, excludedRiskTags, LEVELS_FOR } from "@/shared/exercise-safety";
import type { customExerciseSchema, exerciseQuery } from "@/shared/schemas/workout";
import type { ExerciseMeta } from "@/shared/workout-rules";
import { requirePermission, type GymContext } from "../../auth/context";
import { escapeRegex, type Tx } from "../../db/scope";
import { env } from "../../env";
import { forbidden } from "../../errors";
import { audit } from "../audit";

export function mediaUrl(path: string): string {
  return /^https?:\/\//.test(path) ? path : `${env().EXERCISE_MEDIA_BASE_URL}${path}`;
}

// The library collection already limits reads to global rows plus this gym's own.
const visible = () => ({ isActive: true });

function assertCanBrowse(ctx: GymContext) {
  if (!ctx.permissions.has("workouts.manage") && !ctx.memberId) throw forbidden();
}

export async function searchExercises(tx: Tx, ctx: GymContext, q: z.output<typeof exerciseQuery>) {
  assertCanBrowse(ctx);
  const where: Record<string, unknown> = visible();
  if (q.q) where.name = new RegExp(escapeRegex(q.q), "i");
  if (q.muscle) where.primaryMuscles = q.muscle;
  if (q.equipment) where.equipment = q.equipment;
  if (q.level) where.level = q.level;
  // The gym's own exercises first, then the library, by name.
  const own = await tx.exercises.find({ ...where, gymId: ctx.gym.id }).sort({ name: 1 }).toArray();
  const skip = (q.page - 1) * q.pageSize;
  const ownPage = own.slice(skip, skip + q.pageSize);
  const libSkip = Math.max(0, skip - own.length);
  const lib =
    ownPage.length < q.pageSize
      ? await tx.exercises.find({ ...where, gymId: null }).sort({ name: 1 }).skip(libSkip).limit(q.pageSize - ownPage.length).toArray()
      : [];
  const total = own.length + (await tx.exercises.countDocuments({ ...where, gymId: null }));
  return {
    items: [...ownPage, ...lib].map(({ _id, ...r }) => ({ id: _id, ...r, images: r.images.map(mediaUrl), custom: r.gymId !== null })),
    total,
    page: q.page,
    pageSize: q.pageSize,
  };
}

/** Metadata for the given ids (used to validate and display plans). */
export async function exerciseMap(tx: Tx, ctx: GymContext, ids: string[]) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map<string, ExerciseMeta & { images: string[]; instructions: string[]; videoUrl: string | null }>();
  const rows = await tx.exercises.find({ _id: { $in: unique } }).toArray();
  return new Map(
    rows.map((r) => [
      r._id,
      {
        id: r._id,
        name: r.name,
        level: r.level,
        equipment: r.equipment,
        category: r.category,
        mechanic: r.mechanic,
        primaryMuscles: r.primaryMuscles,
        riskTags: r.riskTags,
        images: r.images.map(mediaUrl),
        instructions: r.instructions,
        videoUrl: r.videoUrl,
      },
    ]),
  );
}

/**
 * Exercises suitable for a member: the gym has the equipment, the level is
 * appropriate and nothing conflicts with reported limitations.
 */
export async function candidatesFor(
  tx: Tx,
  ctx: GymContext,
  profile: { experienceLevel: string; limitationTags: readonly string[] },
): Promise<ExerciseMeta[]> {
  const levels = LEVELS_FOR[profile.experienceLevel] ?? LEVELS_FOR.beginner!;
  const equipment = ctx.gym.settings.availableEquipment ?? [];
  const rows = (
    await tx.exercises
      .find(
        {
          ...visible(),
          level: { $in: levels },
          category: { $in: ["strength", "cardio", "stretching", "plyometrics", "powerlifting"] },
          ...(equipment.length > 0 ? { equipment: { $in: ["body only", ...equipment] } } : {}),
        },
        { projection: { name: 1, level: 1, equipment: 1, category: 1, mechanic: 1, primaryMuscles: 1, riskTags: 1 } },
      )
      .sort({ name: 1 })
      .toArray()
  ).map(({ _id, ...r }) => ({ id: _id, ...r }));
  const excluded = excludedRiskTags(profile.limitationTags);
  return rows.filter((r) => !r.riskTags.some((t) => excluded.has(t as never)));
}

export async function createCustomExercise(tx: Tx, ctx: GymContext, input: z.output<typeof customExerciseSchema>) {
  requirePermission(ctx, "exercises.manage");
  const id = `gym-${randomUUID()}`;
  const row = await tx.exercises.insertOne({
      _id: id,
      name: input.name,
      category: input.category,
      equipment: input.equipment.toLowerCase(),
      level: input.level,
      mechanic: null,
      force: null,
      primaryMuscles: input.primaryMuscles,
      secondaryMuscles: [],
      images: [],
      isActive: true,
      createdAt: new Date(),
      instructions: input.instructions ? input.instructions.split(/\n+/).map((s) => s.trim()).filter(Boolean) : [],
      videoUrl: input.videoUrl ?? null,
      riskTags: deriveRiskTags({ ...input, equipment: input.equipment.toLowerCase(), primaryMuscles: input.primaryMuscles }),
    });
  await audit(tx, ctx, "exercise.create", "exercise", id, { name: input.name });
  const { _id, ...rest } = row;
  return { id: _id, ...rest };
}

export async function equipmentList(tx: Tx, ctx: GymContext) {
  return (await tx.exercises.distinct("equipment", visible())).sort();
}
