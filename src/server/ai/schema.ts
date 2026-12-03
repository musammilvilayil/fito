import { z } from "zod";
import type { JsonSchema } from "./types";

/**
 * JSON Schema from Zod, trimmed to the subset model providers accept for
 * structured output and function declarations (Gemini included). Zod still validates every answer, so
 * dropping `additionalProperties` and the safe-integer bounds loses nothing.
 */
export function toJsonSchema(schema: z.ZodType): JsonSchema {
  return clean(z.toJSONSchema(schema, { io: "input", unrepresentable: "any" })) as JsonSchema;
}

function clean(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(clean);
  if (!node || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === "$schema" || k === "additionalProperties") continue;
    if ((k === "minimum" || k === "maximum") && typeof v === "number" && Math.abs(v) >= Number.MAX_SAFE_INTEGER) continue;
    out[k] = clean(v);
  }
  return out;
}

