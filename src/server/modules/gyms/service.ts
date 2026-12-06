import "server-only";
import type { z } from "zod";
import { DEFAULT_BATCH_HOURS } from "@/shared/batches";
import type { gymProfileSchema, gymSettingsSchema } from "@/shared/schemas/gym";
import { requirePermission, type GymContext } from "../../auth/context";
import { withId, type Tx } from "../../db/scope";
import type { GymSettings } from "../../db/types";
import { notFound } from "../../errors";
import { audit } from "../audit";

export async function getGymProfile(tx: Tx, ctx: GymContext) {
  const gym = await tx.gyms.findOne({ _id: ctx.gym.id });
  if (!gym) throw notFound("Gym not found.");
  return withId(gym);
}

export async function updateGymProfile(tx: Tx, ctx: GymContext, input: z.output<typeof gymProfileSchema>) {
  requirePermission(ctx, "gym.manage");
  const gym = await tx.gyms.findOneAndUpdate({ _id: ctx.gym.id }, { $set: { ...input, updatedAt: new Date() } });
  await audit(tx, ctx, "gym.update", "gym", ctx.gym.id, { fields: Object.keys(input) });
  return withId(gym!);
}

export async function updateGymSettings(tx: Tx, ctx: GymContext, input: z.output<typeof gymSettingsSchema>) {
  requirePermission(ctx, "gym.manage");
  const current = await getGymProfile(tx, ctx);
  const settings: GymSettings = {
    ...current.settings,
    expiringSoonDays: input.expiringSoonDays,
    sessionMinutes: input.sessionMinutes,
    openingHours: input.openingHours,
    allowMemberSignup: input.allowMemberSignup,
    acceptTransfers: input.acceptTransfers ?? current.settings.acceptTransfers ?? true,
    reminders: input.reminders ?? current.settings.reminders ?? true,
    batches: {
      morning: { start: input.morningStart ?? DEFAULT_BATCH_HOURS.morning.start, end: input.morningEnd ?? DEFAULT_BATCH_HOURS.morning.end },
      evening: { start: input.eveningStart ?? DEFAULT_BATCH_HOURS.evening.start, end: input.eveningEnd ?? DEFAULT_BATCH_HOURS.evening.end },
    },
    batchPolicy: input.batchPolicy ?? "warn",
    crowdCapacity: input.crowdCapacity ?? 40,
    crowdAlertPercent: input.crowdAlertPercent ?? current.settings.crowdAlertPercent ?? 90,
    // The Equipment page keeps this in step with the equipment list.
    ...(input.availableEquipment ? { availableEquipment: input.availableEquipment } : {}),
  };
  const gym = await tx.gyms.findOneAndUpdate({ _id: ctx.gym.id }, { $set: { settings, updatedAt: new Date() } });
  await audit(tx, ctx, "gym.settings", "gym", ctx.gym.id, input);
  return withId(gym!);
}
