import "server-only";
import { z } from "zod";
import type { ExerciseMeta } from "@/shared/workout-rules";
import { aiProvider, AiRefusedError, costMicroUsd, type AiProvider } from "../../ai/provider";

/**
 * AI workout drafting. Business code depends on the WorkoutAI interface, so
 * the provider can be swapped without touching plan logic. The API key is
 * read from the server environment only.
 */
export type WorkoutAIInput = {
  goal: string;
  level: string;
  daysPerWeek: number;
  sessionMinutes: number;
  age: number | null;
  gender: string | null;
  preferences: string | null;
  limitations: string | null;
  limitationTags: string[];
  trainerInstructions: string | null;
  candidates: ExerciseMeta[];
  /** Validation problems from a previous attempt, so the model can fix them. */
  previousErrors?: string[];
};

export type WorkoutAIResult = {
  draft: AiPlan;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costMicroUsd: number;
};

export interface WorkoutAI {
  readonly provider: string;
  readonly model: string;
  draftPlan(input: WorkoutAIInput): Promise<WorkoutAIResult>;
}

/**
 * Shape the model must return. Kept simple (types only) because structured
 * output supports a subset of JSON Schema; ranges and formats are enforced
 * afterwards by planContentSchema and checkPlan().
 */
export const aiPlanSchema = z.object({
  name: z.string(),
  rationale: z.string(),
  warmup: z.string(),
  cooldown: z.string(),
  notes: z.string(),
  days: z.array(
    z.object({
      title: z.string(),
      focus: z.string(),
      weekday: z.number().int(),
      exercises: z.array(
        z.object({
          exerciseId: z.string(),
          sets: z.number().int(),
          reps: z.string(),
          restSeconds: z.number().int(),
          notes: z.string(),
        }),
      ),
    }),
  ),
});
export type AiPlan = z.infer<typeof aiPlanSchema>;

export { AiRefusedError };

const SYSTEM = `You draft weekly gym workout plans for certified trainers at gyms in India. A trainer reviews, edits and approves every plan before the member sees it.

Rules:
- Use ONLY exerciseId values from the exercise library in the request. Never invent ids.
- Create exactly the requested number of training days. weekday is 0=Monday … 6=Sunday; spread days sensibly with rest between hard sessions.
- Match volume to experience: beginners 4-6 exercises per session and mostly 2-3 sets; intermediate 5-7 exercises; advanced up to 8.
- Keep each session within the member's available minutes (about 40 seconds per set plus the rest you prescribe, plus a minute per exercise to set up).
- reps is a string like "8-12", "10", "30s", "10min" or "AMRAP". restSeconds is 0-300.
- Respect reported limitations conservatively: the library is already filtered, but prefer stable, machine or supported variations when limitations exist.
- Order each day: big compound movements first, then accessories, then core or conditioning.
- Write short practical notes (form cues) in English. No medical advice or diagnosis.
- rationale: 2-3 sentences for the trainer explaining the split and progression.`;

function libraryText(candidates: ExerciseMeta[]): string {
  return candidates
    .map((c) => `${c.id} | ${c.name} | ${c.primaryMuscles.join(", ")} | ${c.equipment} | ${c.level}${c.mechanic ? ` | ${c.mechanic}` : ""}`)
    .join("\n");
}

export function buildUserPrompt(input: WorkoutAIInput): string {
  const lines = [
    "Member profile (anonymised):",
    `- Goal: ${input.goal}`,
    `- Experience: ${input.level}`,
    `- Training days per week: ${input.daysPerWeek}`,
    `- Minutes per session: ${input.sessionMinutes}`,
    input.age ? `- Age: ${input.age}` : null,
    input.gender ? `- Gender: ${input.gender}` : null,
    input.limitationTags.length ? `- Reported limitations: ${input.limitationTags.join(", ")}` : "- Reported limitations: none",
    input.limitations ? `- Member's own words about limitations: """${input.limitations}"""` : null,
    input.preferences ? `- Preferences: """${input.preferences}"""` : null,
    input.trainerInstructions ? `\nTrainer's instructions: """${input.trainerInstructions}"""` : null,
    input.previousErrors?.length
      ? `\nYour previous draft had these problems. Fix all of them:\n${input.previousErrors.map((e) => `- ${e}`).join("\n")}`
      : null,
    `\nExercise library (id | name | primary muscles | equipment | level | mechanic):\n${libraryText(input.candidates)}`,
  ];
  return lines.filter(Boolean).join("\n");
}

/** Workout drafts on top of the configured AI provider (Gemini in production). */
class ProviderWorkoutAI implements WorkoutAI {
  constructor(private ai: AiProvider) {}
  get provider() {
    return this.ai.name;
  }
  get model() {
    return this.ai.model;
  }

  async draftPlan(input: WorkoutAIInput): Promise<WorkoutAIResult> {
    const r = await this.ai.generateJson({ task: "workout_plan", system: SYSTEM, prompt: buildUserPrompt(input), schema: aiPlanSchema, maxOutputTokens: 16_000 });
    return {
      draft: r.data,
      model: r.model,
      inputTokens: r.usage.inputTokens,
      outputTokens: r.usage.outputTokens,
      costMicroUsd: costMicroUsd(r.model, r.usage),
    };
  }
}

let override: WorkoutAI | null | undefined;
/** Test hook: replace the provider (pass null to simulate "not configured"). */
export function setWorkoutAIForTests(ai: WorkoutAI | null | undefined) {
  override = ai;
}

/** The configured provider, or null when AI isn't set up. */
export function workoutAI(): WorkoutAI | null {
  if (override !== undefined) return override;
  const ai = aiProvider();
  return ai ? new ProviderWorkoutAI(ai) : null;
}
