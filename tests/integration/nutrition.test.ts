import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeProvider } from "@/server/ai/fake";
import { AiRefusedError, setAiProviderForTests, type AiProvider } from "@/server/ai/provider";
import { inGym, type GymContext } from "@/server/auth/context";
import { AppError } from "@/server/errors";
import { findTool, toolsFor } from "@/server/modules/assistant/tools";
import { acceptInvite } from "@/server/modules/auth/service";
import { createMember, createMemberInvite, updateMember } from "@/server/modules/members/service";
import { listNotifications } from "@/server/modules/notifications/service";
import { archiveNutritionPlan, deleteFoodLog, estimateFood, logFood, memberNutrition, myNutrition, saveNutritionPlan } from "@/server/modules/nutrition/service";
import { inviteStaff } from "@/server/modules/staff/service";
import { addDays, todayIn } from "@/shared/dates";
import { foodEstimateSchema, foodLogSchema, nutritionPlanSchema } from "@/shared/schemas/nutrition";
import { contextFor, meta, newGym, resetDb, testDb, uniquePhone } from "../support/db";

const base = { email: null, gender: null, dateOfBirth: null, address: null, emergencyContactName: null, emergencyContactPhone: null, notes: null, joinedOn: null, assignedTrainerId: null };
const status = (e: unknown) => (e instanceof AppError ? e.status : String(e));

async function staff(owner: GymContext, role: "trainer" | "receptionist") {
  const inv = await inGym(owner, (tx) => inviteStaff(tx, owner, { fullName: `A ${role}`, phone: uniquePhone(), email: null, role, specializations: [] }));
  return contextFor((await acceptInvite({ token: inv.inviteUrl.split("/").pop()!, password: "staff-pass-1" }, null, meta)).token!);
}

async function member(owner: GymContext, name: string, trainerId: string | null = null) {
  const m = await inGym(owner, (tx) => createMember(tx, owner, { ...base, fullName: name, phone: uniquePhone(), batch: "any", assignedTrainerId: trainerId }));
  const inv = await inGym(owner, (tx) => createMemberInvite(tx, owner, m!.id));
  const s = await acceptInvite({ token: inv.inviteUrl.split("/").pop()!, password: "member-pass-1" }, null, meta);
  return { id: m!.id, ctx: await contextFor(s.token!) };
}

const PHOTO = { mimeType: "image/jpeg" as const, data: "A".repeat(400) };

describe("nutrition", () => {
  beforeEach(resetDb);
  afterEach(() => setAiProviderForTests(undefined));

  it("lets the assigned trainer set guidance; others can't", async () => {
    const { ctx: owner } = await newGym("Food Gym");
    const trainer = await staff(owner, "trainer");
    const other = await staff(owner, "trainer");
    const desk = await staff(owner, "receptionist");
    const asha = await member(owner, "Asha Nair", trainer.staffId);

    const plan = nutritionPlanSchema.parse({
      title: "Lean bulk",
      dailyCalories: "2400",
      proteinG: 140,
      guidance: "Protein with every meal. Keep fried snacks to once a week.",
      meals: [{ name: "Breakfast", time: "8:00", items: "4 egg whites, 2 rotis" }],
    });
    expect(nutritionPlanSchema.safeParse({ title: "x", guidance: "short" }).success).toBe(false);

    // Trainers only see their own members, so another trainer gets "not found".
    expect(status(await inGym(other, (tx) => saveNutritionPlan(tx, other, asha.id, plan)).catch((e) => e))).toBe(404);
    expect(status(await inGym(desk, (tx) => saveNutritionPlan(tx, desk, asha.id, plan)).catch((e) => e))).toBe(403);
    expect(status(await inGym(asha.ctx, (tx) => saveNutritionPlan(tx, asha.ctx, asha.id, plan)).catch((e) => e))).toBe(403);

    await inGym(trainer, (tx) => saveNutritionPlan(tx, trainer, asha.id, plan));
    const second = await inGym(trainer, (tx) => saveNutritionPlan(tx, trainer, asha.id, { ...plan, title: "Cut" }));
    const mine = await inGym(asha.ctx, (tx) => myNutrition(tx, asha.ctx));
    expect(mine.plan).toMatchObject({ id: second.id, title: "Cut", dailyCalories: 2400, trainerName: "A trainer" });
    const db = await testDb();
    expect(await db.collection("nutritionPlans").countDocuments({ memberId: asha.id, status: "archived" })).toBe(1);
    const note = (await inGym(asha.ctx, (tx) => listNotifications(tx, asha.ctx))).items.find((n) => n.title === "New nutrition guidance: Cut");
    expect(note?.link).toBe("/me/nutrition");

    // Trainers see the member's log; a trainer the member isn't assigned to doesn't.
    expect((await inGym(trainer, (tx) => memberNutrition(tx, trainer, asha.id))).plan?.title).toBe("Cut");
    expect(status(await inGym(other, (tx) => memberNutrition(tx, other, asha.id)).catch((e) => e))).toBe(404);
    // Reassigning the member moves access with them.
    await inGym(owner, (tx) => updateMember(tx, owner, asha.id, { assignedTrainerId: other.staffId } as never));
    expect((await inGym(other, (tx) => memberNutrition(tx, other, asha.id))).member.fullName).toBe("Asha Nair");

    // The member's assistant reads the same guidance (members only).
    const tool = findTool(toolsFor(asha.ctx), "get_my_nutrition")!;
    const out = (await tool.run(asha.ctx, {} as never)) as { data: { guidance: { title: string; dailyCalories: number }; last7Days: unknown[] } };
    expect(out.data.guidance).toMatchObject({ title: "Cut", dailyCalories: 2400 });
    expect(out.data.last7Days).toHaveLength(7);
    expect(findTool(toolsFor(trainer), "get_my_nutrition")).toBeUndefined();

    await inGym(owner, (tx) => archiveNutritionPlan(tx, owner, asha.id));
    expect((await inGym(asha.ctx, (tx) => myNutrition(tx, asha.ctx))).plan).toBeNull();
  });

  it("keeps a private food log with daily totals", async () => {
    const { ctx: owner } = await newGym("Log Gym");
    const asha = await member(owner, "Asha Nair");
    const ravi = await member(owner, "Ravi Menon");
    const today = todayIn("Asia/Kolkata");

    const log = (ctx: GymContext, v: Record<string, unknown>) => inGym(ctx, (tx) => logFood(tx, ctx, foodLogSchema.parse({ meal: "lunch", description: "Rice and fish curry", calories: 650, ...v })));
    const lunch = await log(asha.ctx, { proteinG: "32.5", carbsG: 80, fatG: 18 });
    await log(asha.ctx, { meal: "snack", description: "Banana", calories: 100, carbsG: 25, loggedOn: addDays(today, -1) });
    expect(status(await log(asha.ctx, { loggedOn: addDays(today, 1) }).catch((e) => e))).toBe(400);
    expect(status(await log(asha.ctx, { loggedOn: addDays(today, -40) }).catch((e) => e))).toBe(400);
    expect(foodLogSchema.safeParse({ meal: "lunch", description: "x", calories: 100 }).success).toBe(false);
    expect(foodLogSchema.safeParse({ meal: "lunch", description: "Banana", calories: "" }).success).toBe(false);
    // Staff accounts aren't members: no food log.
    expect(status(await log(owner, {}).catch((e) => e))).toBe(403);

    const mine = await inGym(asha.ctx, (tx) => myNutrition(tx, asha.ctx));
    expect(mine.entries).toHaveLength(1);
    expect(mine.entries[0]).toMatchObject({ source: "manual", aiConfidence: null, proteinG: 32.5 });
    expect(mine.week).toHaveLength(7);
    expect(mine.week.at(-1)).toMatchObject({ date: today, calories: 650, entries: 1 });
    expect(mine.week.at(-2)).toMatchObject({ calories: 100, carbsG: 25 });
    expect((await inGym(asha.ctx, (tx) => myNutrition(tx, asha.ctx, addDays(today, -1)))).entries[0]!.description).toBe("Banana");

    // Ravi can't see or delete Asha's entries.
    expect((await inGym(ravi.ctx, (tx) => myNutrition(tx, ravi.ctx))).entries).toEqual([]);
    expect(status(await inGym(ravi.ctx, (tx) => deleteFoodLog(tx, ravi.ctx, lunch.id)).catch((e) => e))).toBe(404);
    await inGym(asha.ctx, (tx) => deleteFoodLog(tx, asha.ctx, lunch.id));
    expect((await inGym(asha.ctx, (tx) => myNutrition(tx, asha.ctx))).entries).toEqual([]);
  });

  it("estimates meals from a photo or text, logs usage without the photo, and handles failures", async () => {
    const { ctx: owner } = await newGym("AI Food Gym");
    const asha = await member(owner, "Asha Nair");
    const est = (v: Record<string, unknown>) => estimateFood(asha.ctx, foodEstimateSchema.parse(v));

    // Not configured: a clear 503, and the input needs a photo or text.
    setAiProviderForTests(null);
    expect(status(await est({ description: "Masala dosa" }).catch((e) => e))).toBe(503);
    expect(foodEstimateSchema.safeParse({}).success).toBe(false);
    expect(foodEstimateSchema.safeParse({ image: { mimeType: "image/gif", data: PHOTO.data } }).success).toBe(false);

    setAiProviderForTests(fakeProvider());
    const fromText = await est({ description: "Masala dosa with chutney" });
    expect(fromText).toMatchObject({ source: "ai_text", confidence: "medium" });
    expect(fromText.items[0]!.name).toBe("Masala dosa with chutney");
    expect(fromText.total.calories).toBe(fromText.items.reduce((s, i) => s + i.calories, 0));
    const fromPhoto = await est({ image: PHOTO });
    expect(fromPhoto.source).toBe("ai_photo");
    expect(status(await est({ description: "not food: a shoe" }).catch((e) => e))).toBe(400);

    // Staff can't use the member estimate.
    expect(status(await estimateFood(owner, foodEstimateSchema.parse({ description: "Rice" })).catch((e) => e))).toBe(403);

    // The member saves a reviewed estimate.
    await inGym(asha.ctx, (tx) =>
      logFood(tx, asha.ctx, foodLogSchema.parse({ meal: "breakfast", description: fromText.summary, calories: fromText.total.calories, proteinG: fromText.total.proteinG, source: "ai_text", aiConfidence: "medium" })),
    );
    expect((await inGym(asha.ctx, (tx) => myNutrition(tx, asha.ctx))).entries[0]).toMatchObject({ source: "ai_text", aiConfidence: "medium" });

    // Usage is logged, but never the photo or the member's words.
    const db = await testDb();
    const logs = await db.collection("aiGenerations").find({ feature: "food_estimate" }).toArray();
    expect(logs.map((l) => l.status).sort()).toEqual(["succeeded", "succeeded", "succeeded"]);
    expect(JSON.stringify(logs)).not.toContain(PHOTO.data);
    expect(JSON.stringify(logs)).not.toContain("Masala dosa");

    // Provider errors become friendly messages and are logged as failures.
    const failing = (err: Error): AiProvider => ({ ...fakeProvider(), name: "fake", model: "fito-fake", chatModel: "fito-fake", generateJson: () => Promise.reject(err), chat: fakeProvider().chat });
    setAiProviderForTests(failing(new AiRefusedError("blocked")));
    expect(status(await est({ image: PHOTO }).catch((e) => e))).toBe(400);
    setAiProviderForTests(failing(new Error("network down")));
    expect(status(await est({ image: PHOTO }).catch((e) => e))).toBe(503);
    expect(await db.collection("aiGenerations").countDocuments({ feature: "food_estimate", status: "failed" })).toBe(2);

    // Daily cap per person (FOOD_ESTIMATES_DAILY_LIMIT, 15 by default); 5 used above.
    setAiProviderForTests(fakeProvider());
    for (let i = 0; i < 10; i++) await est({ description: "Idli" });
    expect(status(await est({ description: "Idli" }).catch((e) => e))).toBe(429);
  });
});
