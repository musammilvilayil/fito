import "server-only";
import type { z } from "zod";
import type { onboardingSchema } from "@/shared/schemas/onboarding";
import type { GymContext } from "../../auth/context";
import type { Tx } from "../../db/scope";
import { env } from "../../env";
import { conflict, forbidden } from "../../errors";
import { audit } from "../audit";
import { getMember } from "../members/service";
import { addProgressEntry } from "../workouts/tracking";
import { saveHealthScreening, updateFitnessProfile } from "../workouts/service";

/**
 * A member needs first-time setup until they finish it. Members whose
 * fitness profile was already filled in (by staff, or before this step
 * existed) are not sent back through it.
 */
export async function needsOnboarding(tx: Tx, ctx: GymContext): Promise<boolean> {
  if (!ctx.memberId || env().MEMBER_SETUP === "off") return false;
  const m = await tx.members.findOne({ _id: ctx.memberId }, { projection: { onboardedAt: 1, fitnessGoal: 1 } });
  return Boolean(m && !m.onboardedAt && !m.fitnessGoal);
}

/** What the setup screens start from (anything staff already entered). */
export async function onboardingDefaults(tx: Tx, ctx: GymContext) {
  if (!ctx.memberId) throw forbidden("This is for members.");
  const m = await getMember(tx, ctx, ctx.memberId);
  return {
    firstName: m.fullName.split(" ")[0] ?? m.fullName,
    gender: m.gender,
    dateOfBirth: m.dateOfBirth,
    heightCm: m.body.heightCm,
    targetWeightKg: m.body.targetWeightKg,
    batch: m.batch,
    fitness: m.fitness,
    done: Boolean(m.onboardedAt),
  };
}

/** Saves the whole setup in one transaction: details, body, fitness profile, health screening and the first weigh-in. */
export async function completeOnboarding(tx: Tx, ctx: GymContext, input: z.output<typeof onboardingSchema>) {
  const memberId = ctx.memberId;
  if (!memberId) throw forbidden("This is for members. Staff use the dashboard.");
  const current = await tx.members.findOne({ _id: memberId }, { projection: { onboardedAt: 1 } });
  if (current?.onboardedAt) throw conflict("You've already finished setup. Edit your details from your profile.");

  await updateFitnessProfile(tx, ctx, memberId, {
    fitnessGoal: input.fitnessGoal,
    experienceLevel: input.experienceLevel,
    trainingDaysPerWeek: input.trainingDaysPerWeek,
    sessionMinutes: input.sessionMinutes,
    exercisePreferences: null,
    limitations: input.limitations,
    limitationTags: input.limitationTags,
  });
  await saveHealthScreening(tx, ctx, memberId, input.health);
  await addProgressEntry(tx, ctx, memberId, {
    recordedOn: null,
    weightKg: input.weightKg,
    bodyFatPct: null,
    waistCm: null,
    chestCm: null,
    hipsCm: null,
    armCm: null,
    thighCm: null,
    notes: "First weigh-in at setup",
  });
  const now = new Date();
  await tx.members.updateOne(
    { _id: memberId },
    {
      $set: {
        gender: input.gender,
        dateOfBirth: input.dateOfBirth,
        heightCm: input.heightCm,
        targetWeightKg: input.targetWeightKg,
        batch: input.batch,
        onboardedAt: now,
        updatedAt: now,
      },
    },
  );
  await audit(tx, ctx, "member.onboarded", "member", memberId);
  const after = await tx.members.findOne({ _id: memberId }, { projection: { medicalClearanceRequired: 1 } });
  return { ok: true as const, needsClearance: Boolean(after?.medicalClearanceRequired) };
}
