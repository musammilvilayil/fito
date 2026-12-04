import "server-only";
import type { z } from "zod";
import { addDays } from "@/shared/dates";
import { aiFoodEstimateSchema, type foodEstimateSchema, type foodLogSchema, type nutritionPlanSchema } from "@/shared/schemas/nutrition";
import { aiProvider, AiOutputError, AiRefusedError, costMicroUsd } from "../../ai/provider";
import { hasPermission, inGym, type GymContext } from "../../auth/context";
import { rateLimit } from "../../auth/session";
import { withId, type Tx } from "../../db/scope";
import { env } from "../../env";
import { AppError, badRequest, forbidden, notFound, serviceUnavailable, tooManyRequests } from "../../errors";
import { logger } from "../../logger";
import { audit } from "../audit";
import { gymMonthStart } from "../gym-time";
import { getMember, gymToday } from "../members/service";
import { notifyMember } from "../notifications/service";
import { aiLog, assertCanCoach } from "../workouts/service";

/**
 * Nutrition: trainer guidance (targets, advice, a meal pattern), the member's
 * own food log, and AI estimates from a photo or a description. Estimates are
 * never saved on their own: the member reviews and edits them first. Photos
 * are sent to the AI provider for the estimate and not stored by FITO.
 */

/** Per gym per month, a backstop on top of the per-person daily limit (FOOD_ESTIMATES_DAILY_LIMIT). */
const FOOD_ESTIMATES_PER_GYM_MONTH = 2000;

function requireMember(ctx: GymContext) {
  if (!ctx.memberId) throw forbidden("The food log is for members.");
  return ctx.memberId;
}

const round = (n: number) => Math.round(n * 10) / 10;

async function activePlan(tx: Tx, memberId: string) {
  const p = await tx.nutritionPlans.findOne({ memberId, status: "active" }, { sort: { createdAt: -1 } });
  return p ? withId(p) : null;
}

async function dailyTotals(tx: Tx, memberId: string, from: string, to: string) {
  const rows = await tx.foodLogs
    .aggregate<{ _id: string; calories: number; proteinG: number; carbsG: number; fatG: number; entries: number }>([
      { $match: { memberId, loggedOn: { $gte: from, $lte: to } } },
      { $group: { _id: "$loggedOn", calories: { $sum: "$calories" }, proteinG: { $sum: "$proteinG" }, carbsG: { $sum: "$carbsG" }, fatG: { $sum: "$fatG" }, entries: { $sum: 1 } } },
    ])
    .toArray();
  const byDay = new Map(rows.map((r) => [r._id, r]));
  const days: { date: string; calories: number; proteinG: number; carbsG: number; fatG: number; entries: number }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const r = byDay.get(d);
    days.push({ date: d, calories: r?.calories ?? 0, proteinG: round(r?.proteinG ?? 0), carbsG: round(r?.carbsG ?? 0), fatG: round(r?.fatG ?? 0), entries: r?.entries ?? 0 });
  }
  return days;
}

/** The member's own view: guidance, a day's entries and the last 7 days. */
export async function myNutrition(tx: Tx, ctx: GymContext, date?: string) {
  const memberId = requireMember(ctx);
  const today = gymToday(ctx);
  const day = date && date <= today ? date : today;
  const entries = (await tx.foodLogs.find({ memberId, loggedOn: day }).sort({ createdAt: 1 }).toArray()).map(withId);
  return {
    today,
    day,
    plan: await activePlan(tx, memberId),
    entries,
    week: await dailyTotals(tx, memberId, addDays(today, -6), today),
    aiAvailable: aiProvider() !== null,
  };
}

export async function logFood(tx: Tx, ctx: GymContext, input: z.output<typeof foodLogSchema>) {
  const memberId = requireMember(ctx);
  const today = gymToday(ctx);
  const loggedOn = input.loggedOn ?? today;
  if (loggedOn > today) throw badRequest("You can't log food for a future day.", { fieldErrors: { loggedOn: "In the future" } });
  if (loggedOn < addDays(today, -30)) throw badRequest("You can log up to 30 days back.", { fieldErrors: { loggedOn: "Too far back" } });
  if ((await tx.foodLogs.countDocuments({ memberId, loggedOn })) >= 40) throw badRequest("That's a lot of entries for one day. Combine some of them.");
  const row = await tx.foodLogs.insertOne({
    memberId,
    loggedOn,
    meal: input.meal,
    description: input.description,
    calories: input.calories,
    proteinG: round(input.proteinG),
    carbsG: round(input.carbsG),
    fatG: round(input.fatG),
    source: input.source,
    aiConfidence: input.source === "manual" ? null : (input.aiConfidence ?? null),
    createdAt: new Date(),
  });
  return withId(row);
}

export async function deleteFoodLog(tx: Tx, ctx: GymContext, id: string) {
  const memberId = requireMember(ctx);
  const r = await tx.foodLogs.deleteOne({ _id: id, memberId });
  if (r.deletedCount === 0) throw notFound("Entry not found.");
  return { ok: true };
}

/* ------------------------------------------------------------- trainers */

/** A member's guidance and recent food log totals, for their trainer (or managers). */
export async function memberNutrition(tx: Tx, ctx: GymContext, memberId: string) {
  const member = await getMember(tx, ctx, memberId);
  if (ctx.memberId === member.id) throw forbidden();
  assertCanCoach(ctx, member);
  const today = gymToday(ctx);
  const recent = (await tx.foodLogs.find({ memberId }).sort({ loggedOn: -1, createdAt: -1 }).limit(20).toArray()).map(withId);
  return { member: { id: member.id, fullName: member.fullName }, plan: await activePlan(tx, memberId), week: await dailyTotals(tx, memberId, addDays(today, -6), today), recent };
}

/** Replaces the member's active guidance (the old one is archived) and tells them. */
export async function saveNutritionPlan(tx: Tx, ctx: GymContext, memberId: string, input: z.output<typeof nutritionPlanSchema>) {
  const member = await getMember(tx, ctx, memberId);
  if (ctx.memberId === member.id || !hasPermission(ctx, "workouts.manage")) throw forbidden("Only trainers and managers can set nutrition guidance.");
  assertCanCoach(ctx, member);
  const now = new Date();
  await tx.nutritionPlans.updateMany({ memberId, status: "active" }, { $set: { status: "archived", updatedAt: now } });
  const trainer = ctx.staffId ? await tx.gymStaff.findOne({ _id: ctx.staffId }, { projection: { fullName: 1 } }) : null;
  const row = await tx.nutritionPlans.insertOne({
    memberId,
    trainerStaffId: ctx.staffId,
    trainerName: trainer?.fullName ?? ctx.user.fullName,
    title: input.title,
    dailyCalories: input.dailyCalories,
    proteinG: input.proteinG,
    carbsG: input.carbsG,
    fatG: input.fatG,
    guidance: input.guidance,
    meals: input.meals.map((m) => ({ name: m.name, time: m.time, items: m.items })),
    status: "active",
    createdAt: now,
    updatedAt: now,
  });
  await notifyMember(tx, ctx, memberId, { type: "nutrition.plan", title: `New nutrition guidance: ${input.title}`, link: "/me/nutrition" });
  await audit(tx, ctx, "nutrition.plan_saved", "member", memberId, { planId: row._id });
  return withId(row);
}

export async function archiveNutritionPlan(tx: Tx, ctx: GymContext, memberId: string) {
  const member = await getMember(tx, ctx, memberId);
  if (ctx.memberId === member.id || !hasPermission(ctx, "workouts.manage")) throw forbidden();
  assertCanCoach(ctx, member);
  await tx.nutritionPlans.updateMany({ memberId, status: "active" }, { $set: { status: "archived", updatedAt: new Date() } });
  await audit(tx, ctx, "nutrition.plan_archived", "member", memberId);
  return { ok: true };
}

/* ---------------------------------------------------------- AI estimate */

const SYSTEM = [
  "You estimate the nutrition of a meal for a fitness app used mostly in India.",
  "Identify each food item, estimate a realistic portion (use Indian household measures such as katori, roti, cup or piece where natural), and give calories and grams of protein, carbohydrate and fat per item.",
  "Account for typical cooking oil and ghee. If the photo is unclear or the description vague, say so in notes and lower the confidence.",
  "If the image or text is not food or drink, set isFood to false and return no items.",
  "Never give medical advice. Keep notes under 300 characters.",
].join(" ");

/**
 * Estimates a meal from a photo and/or description. Runs outside any
 * transaction; usage is logged without the photo or the member's text.
 */
export async function estimateFood(ctx: GymContext, input: z.output<typeof foodEstimateSchema>) {
  requireMember(ctx);
  const ai = aiProvider();
  if (!ai) throw serviceUnavailable("Food estimates aren't available at this gym yet. You can still log food by hand.");
  const perDay = env().FOOD_ESTIMATES_DAILY_LIMIT;
  await rateLimit(`food-estimate:${ctx.user.id}`, perDay, 86_400).catch((err: unknown) => {
    if (err instanceof AppError && err.status === 429) throw tooManyRequests(`You've used today's ${perDay} estimates. Log the rest by hand.`);
    throw err;
  });
  const used = await inGym(ctx, (tx) => tx.aiGenerations.countDocuments({ feature: "food_estimate", createdAt: { $gte: gymMonthStart(ctx) } }));
  if (used >= FOOD_ESTIMATES_PER_GYM_MONTH) throw tooManyRequests("Your gym has used this month's food estimates. Log food by hand for now.");

  const prompt = [
    input.image ? "Estimate the nutrition of the meal in the photo." : "Estimate the nutrition of this meal.",
    input.description ? `Description: """${input.description}"""` : null,
  ]
    .filter(Boolean)
    .join("\n");
  const started = Date.now();
  const base = { memberId: ctx.memberId, feature: "food_estimate", provider: ai.name, model: ai.model, input: { photo: Boolean(input.image), descriptionChars: input.description?.length ?? 0 } } as const;
  try {
    const r = await ai.generateJson({ task: "food_estimate", system: SYSTEM, prompt, images: input.image ? [input.image] : undefined, schema: aiFoodEstimateSchema, maxOutputTokens: 2000 });
    const items = r.data.items.map((i) => ({ ...i, calories: Math.round(i.calories), proteinG: round(i.proteinG), carbsG: round(i.carbsG), fatG: round(i.fatG) }));
    const total = items.reduce((t, i) => ({ calories: t.calories + i.calories, proteinG: round(t.proteinG + i.proteinG), carbsG: round(t.carbsG + i.carbsG), fatG: round(t.fatG + i.fatG) }), { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 });
    await inGym(ctx, (tx) =>
      tx.aiGenerations.insertOne(
        aiLog(ctx, {
          ...base,
          model: r.model,
          status: "succeeded",
          output: { isFood: r.data.isFood, confidence: r.data.confidence, items: items.length, calories: total.calories },
          inputTokens: r.usage.inputTokens,
          outputTokens: r.usage.outputTokens,
          costMicroUsd: costMicroUsd(r.model, r.usage),
          latencyMs: Date.now() - started,
        }),
      ),
    );
    if (!r.data.isFood || items.length === 0) throw badRequest("That doesn't look like food. Try another photo or describe the meal.");
    return { summary: r.data.summary, confidence: r.data.confidence, notes: r.data.notes, items, total, source: input.image ? ("ai_photo" as const) : ("ai_text" as const) };
  } catch (err) {
    if (err instanceof AppError) throw err;
    const status = err instanceof AiOutputError ? "invalid_output" : "failed";
    await inGym(ctx, (tx) => tx.aiGenerations.insertOne(aiLog(ctx, { ...base, status, errorMessage: err instanceof Error ? err.message.slice(0, 300) : "unknown", latencyMs: Date.now() - started }))).catch(() => undefined);
    if (err instanceof AiRefusedError) throw badRequest("We couldn't estimate that photo. Try another one or describe the meal.");
    logger.warn("food_estimate_failed", { error: err instanceof Error ? err.message : String(err) });
    throw serviceUnavailable("The estimate didn't work this time. Try again, or log the meal by hand.");
  }
}
