import "server-only";
import { aiProvider, type AiChatReply, type AiChatRequest } from "../../ai/provider";

/**
 * Provider boundary for the in-app assistant. The service builds the
 * request (system prompt, role-filtered tools, the stored transcript) and
 * runs the tools; a model only turns one request into one reply, streaming
 * text as it arrives. Gemini serves production; tests script their own.
 */
export type AssistantRequest = Omit<AiChatRequest, "signal">;

export interface AssistantModel {
  readonly provider: string;
  readonly model: string;
  turn(req: AssistantRequest, onText: (delta: string) => void, signal?: AbortSignal): Promise<AiChatReply>;
}

let override: AssistantModel | null | undefined;

/** Tests swap in a scripted model (null simulates "not configured"). */
export function setAssistantModelForTests(model: AssistantModel | null | undefined) {
  override = model;
}

/** The configured assistant model, or null when no provider is set up. */
export function assistantModel(): AssistantModel | null {
  if (override !== undefined) return override;
  const ai = aiProvider();
  if (!ai) return null;
  return {
    provider: ai.name,
    model: ai.chatModel,
    turn: (req, onText, signal) => ai.chat({ ...req, ...(signal ? { signal } : {}) }, onText),
  };
}
