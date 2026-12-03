import "server-only";
import { randomUUID } from "node:crypto";
import { GoogleGenAI, type Content, type GenerateContentResponse, type Part } from "@google/genai";
import type { AiChatReply, AiChatRequest, AiJsonReply, AiJsonRequest, AiMessage, AiProvider, AiStop, AiTextPart, AiToolCallPart, AiUsage } from "./types";
import { toJsonSchema } from "./schema";
import { AiOutputError, AiRefusedError } from "./types";

/** Ids we make up for calls the API returned without one; never sent back. */
const LOCAL_ID = "fito_";

const REFUSAL_REASONS = new Set(["SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "IMAGE_SAFETY", "IMAGE_PROHIBITED_CONTENT"]);

function usageOf(r: GenerateContentResponse | undefined): AiUsage {
  const u = r?.usageMetadata;
  return {
    inputTokens: (u?.promptTokenCount ?? 0) + (u?.toolUsePromptTokenCount ?? 0),
    // Thinking tokens are billed as output.
    outputTokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
    cachedTokens: u?.cachedContentTokenCount ?? 0,
  };
}

function refused(r: GenerateContentResponse): boolean {
  if (r.promptFeedback?.blockReason) return true;
  const reason = r.candidates?.[0]?.finishReason;
  return reason ? REFUSAL_REASONS.has(reason) : false;
}

function parseOutput(output: string): Record<string, unknown> {
  try {
    const v = JSON.parse(output) as unknown;
    return { output: v };
  } catch {
    return { output };
  }
}

/** FITO's neutral transcript → Gemini contents (consecutive same-role turns merged). */
export function toContents(messages: AiMessage[]): Content[] {
  const contents: Content[] = [];
  const push = (role: "user" | "model", parts: Part[]) => {
    if (parts.length === 0) return;
    const last = contents.at(-1);
    if (last && last.role === role) last.parts!.push(...parts);
    else contents.push({ role, parts: [...parts] });
  };
  for (const m of messages) {
    if (m.role === "context") {
      push("user", [{ text: `[Context from FITO, not from the person] ${m.text}` }]);
    } else if (m.role === "user") {
      push(
        "user",
        m.parts.map((p): Part =>
          p.type === "text"
            ? { text: p.text }
            : {
                functionResponse: {
                  ...(p.callId.startsWith(LOCAL_ID) ? {} : { id: p.callId }),
                  name: p.name,
                  response: p.isError ? { error: p.output } : parseOutput(p.output),
                },
              },
        ),
      );
    } else {
      push(
        "model",
        m.parts.map((p): Part =>
          p.type === "text"
            ? { text: p.text, ...(p.signature ? { thoughtSignature: p.signature } : {}) }
            : {
                functionCall: { ...(p.id.startsWith(LOCAL_ID) ? {} : { id: p.id }), name: p.name, args: p.input },
                ...(p.signature ? { thoughtSignature: p.signature } : {}),
              },
        ),
      );
    }
  }
  return contents;
}

class GeminiProvider implements AiProvider {
  readonly name = "gemini" as const;
  private client: GoogleGenAI;

  constructor(
    apiKey: string,
    readonly model: string,
    readonly chatModel: string,
  ) {
    this.client = new GoogleGenAI({ apiKey, httpOptions: { timeout: 90_000, retryOptions: { attempts: 2 } } });
  }

  async generateJson<T>(req: AiJsonRequest<T>): Promise<AiJsonReply<T>> {
    const parts: Part[] = [...(req.images ?? []).map((i) => ({ inlineData: { mimeType: i.mimeType, data: i.data } })), { text: req.prompt }];
    const r = await this.client.models.generateContent({
      model: this.model,
      contents: [{ role: "user", parts }],
      config: {
        systemInstruction: req.system,
        responseMimeType: "application/json",
        responseJsonSchema: toJsonSchema(req.schema),
        maxOutputTokens: req.maxOutputTokens ?? 16_000,
        ...(req.signal ? { abortSignal: req.signal } : {}),
      },
    });
    if (refused(r)) throw new AiRefusedError("The AI declined this request.");
    const text = (r.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text)
      .join("");
    if (!text) throw new AiOutputError(`The AI returned no answer (${r.candidates?.[0]?.finishReason ?? "no candidates"}).`);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new AiOutputError("The AI answer wasn't valid JSON.");
    }
    const parsed = req.schema.safeParse(json);
    if (!parsed.success) throw new AiOutputError(`The AI answer didn't match the expected shape: ${parsed.error.issues[0]?.message ?? "invalid"}`);
    return { data: parsed.data, usage: usageOf(r), model: r.modelVersion ?? this.model };
  }

  async chat(req: AiChatRequest, onText: (delta: string) => void): Promise<AiChatReply> {
    const stream = await this.client.models.generateContentStream({
      model: this.chatModel,
      contents: toContents(req.messages),
      config: {
        systemInstruction: req.system,
        ...(req.tools.length
          ? { tools: [{ functionDeclarations: req.tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }] }
          : {}),
        maxOutputTokens: 8192,
        ...(req.signal ? { abortSignal: req.signal } : {}),
      },
    });
    const parts: (AiTextPart | AiToolCallPart)[] = [];
    let last: GenerateContentResponse | undefined;
    let finish: string | undefined;
    let blocked = false;
    for await (const chunk of stream) {
      last = chunk;
      if (refused(chunk)) blocked = true;
      const candidate = chunk.candidates?.[0];
      if (candidate?.finishReason) finish = candidate.finishReason;
      for (const p of candidate?.content?.parts ?? []) {
        if (p.functionCall) {
          parts.push({
            type: "tool_call",
            id: p.functionCall.id ?? `${LOCAL_ID}${randomUUID()}`,
            name: p.functionCall.name ?? "",
            input: p.functionCall.args ?? {},
            ...(p.thoughtSignature ? { signature: p.thoughtSignature } : {}),
          });
          continue;
        }
        if (p.thought) continue;
        if (typeof p.text !== "string") continue;
        if (p.text) onText(p.text);
        const prev = parts.at(-1);
        // Streamed text arrives in pieces; keep it as one part (with its signature, if any).
        if (prev?.type === "text" && !prev.signature) {
          prev.text += p.text;
          if (p.thoughtSignature) prev.signature = p.thoughtSignature;
        } else if (p.text || p.thoughtSignature) {
          parts.push({ type: "text", text: p.text, ...(p.thoughtSignature ? { signature: p.thoughtSignature } : {}) });
        }
      }
    }
    const usage = usageOf(last);
    const model = last?.modelVersion ?? this.chatModel;
    if (blocked) return { parts: [], stop: "refusal", usage, model };
    const hasCalls = parts.some((p) => p.type === "tool_call");
    let stop: AiStop = hasCalls ? "tool_calls" : "end";
    if (finish === "MAX_TOKENS") stop = "max_tokens";
    if (finish === "MALFORMED_FUNCTION_CALL" && !hasCalls) {
      throw new AiOutputError("The AI produced a malformed tool call.");
    }
    return { parts, stop, usage, model };
  }
}

export function geminiProvider(apiKey: string, model: string, chatModel: string): AiProvider {
  return new GeminiProvider(apiKey, model, chatModel);
}
