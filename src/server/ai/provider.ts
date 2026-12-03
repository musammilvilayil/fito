import "server-only";
import { env } from "../env";
import { fakeProvider } from "./fake";
import { geminiProvider } from "./gemini";
import type { AiProvider, AiUsage } from "./types";

/**
 * Provider boundary for every AI feature in FITO (workout drafts, the chat
 * assistant, food-photo estimates). Business code speaks this neutral
 * format; Gemini is the production provider and a scripted stand-in serves
 * automated tests. API keys are read from the server environment only.
 */

export * from "./types";

let override: AiProvider | null | undefined;

/** Tests swap in their own provider (null simulates "not configured"). */
export function setAiProviderForTests(provider: AiProvider | null | undefined) {
  override = provider;
}

/** The configured provider, or null when AI isn't set up (no API key). */
export function aiProvider(): AiProvider | null {
  if (override !== undefined) return override;
  const e = env();
  if (e.AI_PROVIDER === "fake") return fakeProvider();
  if (!e.GEMINI_API_KEY) return null;
  return geminiProvider(e.GEMINI_API_KEY, e.AI_MODEL, e.ASSISTANT_MODEL ?? e.AI_MODEL);
}

/** Human-readable provider name for settings screens. */
export function aiProviderLabel(): string {
  const p = aiProvider();
  if (!p) return "Not connected";
  return p.name === "gemini" ? `Google Gemini (${p.model})` : "Scripted test model";
}

/**
 * Estimated USD per million tokens [input, output] by model family. Google
 * changes prices between releases, so set AI_PRICE_INPUT_PER_MTOK and
 * AI_PRICE_OUTPUT_PER_MTOK to match your billing; these are only used for
 * the usage estimates owners see.
 */
const FAMILY_PRICES: [RegExp, [number, number]][] = [
  [/flash-lite/, [0.1, 0.4]],
  [/flash/, [0.5, 3]],
  [/pro/, [2, 12]],
];

/** Estimated cost in micro-USD (1e-6 USD). Cached input is billed at a quarter. */
export function costMicroUsd(model: string, usage: AiUsage): number {
  const e = env();
  if (model.startsWith("fito-")) return 0;
  const family = FAMILY_PRICES.find(([re]) => re.test(model))?.[1] ?? FAMILY_PRICES[1]![1];
  const pin = e.AI_PRICE_INPUT_PER_MTOK ?? family[0];
  const pout = e.AI_PRICE_OUTPUT_PER_MTOK ?? family[1];
  const fresh = Math.max(0, usage.inputTokens - usage.cachedTokens);
  return Math.round(fresh * pin + usage.cachedTokens * pin * 0.25 + usage.outputTokens * pout);
}

