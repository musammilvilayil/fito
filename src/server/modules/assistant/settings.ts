import "server-only";
import { ApiError } from "@google/genai";
import type { z } from "zod";
import type { aiSettingsSchema } from "@/shared/schemas/assistant";
import { requirePermission, type GymContext } from "../../auth/context";
import { rateLimit } from "../../auth/session";
import { aiProvider, aiProviderLabel } from "../../ai/provider";
import type { Tx } from "../../db/scope";
import type { GymSettings } from "../../db/types";
import { env } from "../../env";
import { audit } from "../audit";
import { getGymProfile } from "../gyms/service";
import { aiMonthlyLimit, aiUsage } from "../workouts/service";
import { assistantModel } from "./model";
import { assistantSettings, assistantUsage } from "./service";

/** Settings → AI: connection status (never the key), usage this month and the gym's limits. */
export async function getAiSettings(tx: Tx, ctx: GymContext) {
  requirePermission(ctx, "gym.manage");
  const e = env();
  const model = assistantModel();
  return {
    connected: model !== null,
    provider: model?.provider ?? null,
    providerLabel: aiProviderLabel(),
    model: model?.model ?? e.ASSISTANT_MODEL ?? e.AI_MODEL,
    workoutModel: e.AI_MODEL,
    settings: { aiMonthlyLimit: aiMonthlyLimit(ctx), ...assistantSettingsFlat(ctx) },
    usage: { workouts: await aiUsage(tx, ctx), assistant: await assistantUsage(tx, ctx) },
  };
}

function assistantSettingsFlat(ctx: GymContext) {
  const a = assistantSettings(ctx);
  return { assistantMembers: a.members, assistantStaff: a.staff, assistantMonthlyMessagesPerUser: a.monthlyMessagesPerUser };
}

export async function updateAiSettings(tx: Tx, ctx: GymContext, input: z.output<typeof aiSettingsSchema>) {
  requirePermission(ctx, "gym.manage");
  const current = await getGymProfile(tx, ctx);
  const settings: GymSettings = {
    ...current.settings,
    aiMonthlyLimit: input.aiMonthlyLimit,
    assistant: { members: input.assistantMembers, staff: input.assistantStaff, monthlyMessagesPerUser: input.assistantMonthlyMessagesPerUser },
  };
  await tx.gyms.updateOne({ _id: ctx.gym.id }, { $set: { settings, updatedAt: new Date() } });
  await audit(tx, ctx, "gym.ai_settings", "gym", ctx.gym.id, input);
  return settings;
}

/** Sends one tiny request to check the server's API key works. */
export async function testAiConnection(ctx: GymContext) {
  requirePermission(ctx, "gym.manage");
  await rateLimit(`ai-test:${ctx.gym.id}`, 5, 3600);
  const ai = aiProvider();
  if (!ai) return { ok: false as const, message: "No Gemini API key is set on the server (GEMINI_API_KEY)." };
  const started = Date.now();
  try {
    const reply = await ai.chat(
      { system: "You are a connection check. Reply with the single word OK.", tools: [], messages: [{ role: "user", parts: [{ type: "text", text: "Connection check" }] }] },
      () => undefined,
    );
    return { ok: true as const, model: reply.model, latencyMs: Date.now() - started };
  } catch (err) {
    let message = "The request failed. Check the server logs.";
    if (err instanceof ApiError) {
      if (err.status === 400 && /api key/i.test(err.message)) message = "Google rejected the API key. Check GEMINI_API_KEY on the server.";
      else if (err.status === 401 || err.status === 403) message = "The API key doesn't have access to this model. Check GEMINI_API_KEY and AI_MODEL.";
      else if (err.status === 404) message = "That Gemini model wasn't found. Check AI_MODEL on the server.";
      else if (err.status === 429) message = "Gemini is rate-limiting this key right now. Try again in a minute.";
      else message = `Gemini returned an error (${err.status}).`;
    } else if (err instanceof TypeError) {
      message = "The server couldn't reach Gemini. Check its outbound network access.";
    }
    return { ok: false as const, message };
  }
}
