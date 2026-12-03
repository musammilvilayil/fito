import type { z } from "zod";

/** Neutral AI message and request types shared by every provider. */

export type JsonSchema = Record<string, unknown>;
export type AiImage = { mimeType: string; /** base64 */ data: string };

export type AiToolDef = { name: string; description: string; parameters: JsonSchema };

/** `signature` is the provider's opaque reasoning signature; it must be sent back unchanged. */
export type AiTextPart = { type: "text"; text: string; signature?: string };
export type AiToolCallPart = { type: "tool_call"; id: string; name: string; input: Record<string, unknown>; signature?: string };
export type AiToolResultPart = { type: "tool_result"; callId: string; name: string; output: string; isError?: boolean };

export type AiMessage =
  | { role: "user"; parts: (AiTextPart | AiToolResultPart)[] }
  | { role: "assistant"; parts: (AiTextPart | AiToolCallPart)[] }
  /** Facts from FITO (today's date, who is asking), never from the person. */
  | { role: "context"; text: string };

export type AiUsage = { inputTokens: number; outputTokens: number; cachedTokens: number };
export type AiStop = "end" | "tool_calls" | "max_tokens" | "refusal";

export type AiChatRequest = { system: string; tools: AiToolDef[]; messages: AiMessage[]; signal?: AbortSignal };
export type AiChatReply = { parts: (AiTextPart | AiToolCallPart)[]; stop: AiStop; usage: AiUsage; model: string };

export type AiJsonRequest<T> = {
  /** What the call is for; the test stand-in uses it to pick a scripted answer. */
  task: "workout_plan" | "food_estimate";
  system: string;
  prompt: string;
  images?: AiImage[];
  schema: z.ZodType<T>;
  maxOutputTokens?: number;
  signal?: AbortSignal;
};
export type AiJsonReply<T> = { data: T; usage: AiUsage; model: string };

export interface AiProvider {
  readonly name: "gemini" | "fake";
  /** Model for structured tasks (workout drafts, food estimates). */
  readonly model: string;
  /** Model for the chat assistant. */
  readonly chatModel: string;
  generateJson<T>(req: AiJsonRequest<T>): Promise<AiJsonReply<T>>;
  /** One model message, streaming text through `onText` as it arrives. */
  chat(req: AiChatRequest, onText: (delta: string) => void): Promise<AiChatReply>;
}

/** The model declined (safety filters). */
export class AiRefusedError extends Error {}
/** The model answered, but not in the required shape. */
export class AiOutputError extends Error {}

export const NO_USAGE: AiUsage = { inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
