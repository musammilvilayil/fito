"use client";

import {
  ArrowLeft,
  ArrowRight,
  Bike,
  Check,
  Dumbbell,
  Flame,
  HeartPulse,
  Moon,
  Repeat2,
  Sparkles,
  Sun,
  Clock,
  Trophy,
  type LucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { BorderBeam } from "@/components/fx/border-beam";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FormError, Input, Textarea } from "@/components/ui/form";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { BATCH_LABELS, batchHoursLabel, type Batch, type BatchHours } from "@/shared/batches";
import { LIMITATION_LABELS, LIMITATION_TAGS, type LimitationTag } from "@/shared/exercise-safety";
import { GENDER_LABELS, GENDERS } from "@/shared/schemas/member";
import {
  aboutStepSchema,
  bmi,
  bmiBand,
  bodyStepSchema,
  goalStepSchema,
  onboardingSchema,
  routineStepSchema,
} from "@/shared/schemas/onboarding";
import { EXPERIENCE_LEVELS, GOAL_LABELS, HEALTH_QUESTIONS, LEVEL_LABELS, type ExperienceLevel, type FitnessGoal } from "@/shared/schemas/workout";

type Values = {
  gender: string;
  dateOfBirth: string;
  heightCm: string;
  weightKg: string;
  targetWeightKg: string;
  fitnessGoal: string;
  experienceLevel: string;
  trainingDaysPerWeek: number;
  sessionMinutes: number;
  batch: Batch;
  limitationTags: string[];
  limitations: string;
};

const STEPS = [
  { key: "about", label: "About you", title: "Let's get to know you", sub: "This helps your trainer plan safely for your age." },
  { key: "body", label: "Your body", title: "Your starting point", sub: "We'll save today's weight as your first weigh-in." },
  { key: "goal", label: "Your goal", title: "What are you training for?", sub: "Pick the one that matters most right now." },
  { key: "routine", label: "Your routine", title: "How do you like to train?", sub: "Plans are built around the time you actually have." },
  { key: "health", label: "Health check", title: "A quick health check", sub: "Answer honestly. Your trainer sees this, nobody else." },
] as const;

const GOAL_ICONS: Record<FitnessGoal, LucideIcon> = {
  weight_loss: Flame,
  muscle_gain: Dumbbell,
  strength: Trophy,
  general_fitness: HeartPulse,
  endurance: Bike,
  body_recomposition: Repeat2,
};
const GOAL_BLURBS: Record<FitnessGoal, string> = {
  weight_loss: "Burn fat and feel lighter",
  muscle_gain: "Build size and shape",
  strength: "Lift heavier, get stronger",
  general_fitness: "Stay active and healthy",
  endurance: "Go longer without gassing out",
  body_recomposition: "Lose fat and gain muscle",
};
const LEVEL_BLURBS: Record<ExperienceLevel, string> = {
  beginner: "New, or back after a long break",
  intermediate: "Training regularly for 6+ months",
  advanced: "Years of consistent training",
};
const SESSION_OPTIONS = [30, 45, 60, 75, 90];
const BATCH_ICONS: Record<Batch, LucideIcon> = { morning: Sun, evening: Moon, any: Clock };

type Errors = Partial<Record<string, string>>;

function issues(result: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }): Errors {
  if (result.success || !result.error) return {};
  const out: Errors = {};
  for (const i of result.error.issues) {
    const k = String(i.path[0] ?? "_");
    out[k] ??= i.message;
  }
  return out;
}

export function SetupWizard({ firstName, initial, batchHours }: { firstName: string; initial: Values; batchHours: BatchHours }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [v, setV] = useState<Values>(initial);
  const [health, setHealth] = useState<Record<string, boolean>>(() => Object.fromEntries(HEALTH_QUESTIONS.map((q) => [q.key, false])));
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<null | { needsClearance: boolean }>(null);

  const set = <K extends keyof Values>(k: K, value: Values[K]) => {
    setV((s) => ({ ...s, [k]: value }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const bmiValue = useMemo(() => bmi(Number(v.heightCm) || null, Number(v.weightKg) || null), [v.heightCm, v.weightKg]);
  const meta = STEPS[step]!;

  function validate(i: number): boolean {
    const schema = [aboutStepSchema, bodyStepSchema, goalStepSchema, routineStepSchema][i];
    if (!schema) return true;
    const errs = issues(schema.safeParse(v));
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  function next() {
    if (!validate(step)) return;
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function finish() {
    setFormError(null);
    const payload = { ...v, health };
    const parsed = onboardingSchema.safeParse(payload);
    if (!parsed.success) {
      const errs = issues(parsed);
      setErrors(errs);
      const first = STEPS.findIndex((_, i) => {
        const s = [aboutStepSchema, bodyStepSchema, goalStepSchema, routineStepSchema][i];
        return s ? !s.safeParse(v).success : false;
      });
      if (first >= 0) setStep(first);
      else setFormError(Object.values(errs)[0] ?? "Check your answers.");
      return;
    }
    setSaving(true);
    try {
      const r = await api<{ needsClearance: boolean }>("/me/onboarding", { method: "POST", body: payload });
      setDone({ needsClearance: r.needsClearance });
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (done) {
    return (
      <div className="animate-rise pt-6 text-center">
        <div className="relative mx-auto grid size-20 place-items-center rounded-full bg-lime text-lime-ink">
          <Check className="size-9" strokeWidth={2.5} />
        </div>
        <h1 className="mt-6 font-display text-[34px] font-bold leading-[1.02] tracking-[-0.04em]">You&apos;re all set, {firstName}.</h1>
        <p className="mx-auto mt-3 max-w-sm text-[15px] text-ink-muted">
          Your trainer can now build a plan around your goal of{" "}
          <span className="text-ink">{GOAL_LABELS[v.fitnessGoal as FitnessGoal]?.toLowerCase()}</span>.
        </p>
        {done.needsClearance && (
          <p className="mx-auto mt-4 max-w-sm rounded-xl border border-warning/30 bg-warning/10 p-3 text-left text-[13px] text-ink-muted">
            <span className="font-medium text-warning">One more thing:</span> from your health answers, a trainer will check with you before your first
            plan. This keeps you safe.
          </p>
        )}
        <div className="mx-auto mt-8 grid max-w-sm grid-cols-3 gap-2 text-left">
          <Summary label="Height" value={`${v.heightCm} cm`} />
          <Summary label="Weight" value={`${v.weightKg} kg`} />
          <Summary label="BMI" value={bmiValue ? String(bmiValue) : "—"} />
        </div>
        <Button
          size="xl"
          className="mt-8 w-full max-w-sm"
          onClick={() => {
            toast.success("Profile saved");
            router.replace("/me");
            router.refresh();
          }}
        >
          Go to my home <ArrowRight />
        </Button>
      </div>
    );
  }

  return (
    <div>
      {/* Progress */}
      <div className="mb-6">
        <div className="flex items-center justify-between text-[12px] font-medium uppercase tracking-[0.12em]">
          <span className="text-lime">{meta.label}</span>
          <span className="text-ink-subtle">
            Step {step + 1} of {STEPS.length}
          </span>
        </div>
        <div className="mt-2 flex gap-1.5" aria-hidden>
          {STEPS.map((s, i) => (
            <span key={s.key} className={cn("h-1 flex-1 rounded-full transition-colors duration-500", i <= step ? "bg-lime" : "bg-line")} />
          ))}
        </div>
      </div>

      {step === 0 && (
        <p className="mb-1 inline-flex items-center gap-1.5 text-[13px] text-ink-muted">
          <Sparkles className="size-3.5 text-lime" /> Welcome, {firstName}. Five quick steps, about a minute.
        </p>
      )}
      <h1 key={meta.key} className="animate-rise font-display text-[30px] font-bold leading-[1.04] tracking-[-0.04em] sm:text-[36px]">
        {meta.title}
      </h1>
      <p className="mt-2 text-[14.5px] text-ink-muted">{meta.sub}</p>

      <div key={`body-${meta.key}`} className="relative mt-7 animate-rise overflow-hidden rounded-3xl border border-line bg-surface/80 p-5 backdrop-blur-sm sm:p-6">
        <BorderBeam />

        {step === 0 && (
          <div className="space-y-6">
            <Field label="Gender" error={errors.gender} required>
              <div className="grid grid-cols-2 gap-2">
                {GENDERS.map((g) => (
                  <Choice key={g} selected={v.gender === g} onClick={() => set("gender", g)}>
                    {GENDER_LABELS[g]}
                  </Choice>
                ))}
              </div>
            </Field>
            <Field label="Date of birth" htmlFor="dob" error={errors.dateOfBirth} required>
              <Input
                id="dob"
                type="date"
                value={v.dateOfBirth}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(e) => set("dateOfBirth", e.target.value)}
                aria-invalid={Boolean(errors.dateOfBirth)}
              />
            </Field>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Height" htmlFor="height" error={errors.heightCm} required>
                <Unit unit="cm">
                  <Input
                    id="height"
                    inputMode="decimal"
                    placeholder="170"
                    value={v.heightCm}
                    onChange={(e) => set("heightCm", e.target.value)}
                    aria-invalid={Boolean(errors.heightCm)}
                  />
                </Unit>
              </Field>
              <Field label="Weight today" htmlFor="weight" error={errors.weightKg} required>
                <Unit unit="kg">
                  <Input
                    id="weight"
                    inputMode="decimal"
                    placeholder="70"
                    value={v.weightKg}
                    onChange={(e) => set("weightKg", e.target.value)}
                    aria-invalid={Boolean(errors.weightKg)}
                  />
                </Unit>
              </Field>
            </div>
            <Field label="Target weight" htmlFor="target" hint="Optional. Leave empty if you're not sure." error={errors.targetWeightKg}>
              <Unit unit="kg">
                <Input
                  id="target"
                  inputMode="decimal"
                  placeholder="65"
                  value={v.targetWeightKg}
                  onChange={(e) => set("targetWeightKg", e.target.value)}
                  aria-invalid={Boolean(errors.targetWeightKg)}
                />
              </Unit>
            </Field>
            <BmiCard value={bmiValue} weight={Number(v.weightKg) || null} target={Number(v.targetWeightKg) || null} />
          </div>
        )}

        {step === 2 && (
          <div className="space-y-6">
            <div>
              <div className="grid grid-cols-2 gap-2.5">
                {(Object.keys(GOAL_LABELS) as FitnessGoal[]).map((g) => {
                  const Icon = GOAL_ICONS[g];
                  const sel = v.fitnessGoal === g;
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() => set("fitnessGoal", g)}
                      aria-pressed={sel}
                      className={cn(
                        "group flex flex-col items-start gap-3 rounded-2xl border p-3.5 text-left transition-[border-color,background-color,transform] active:scale-[0.98]",
                        sel ? "border-lime bg-lime-soft" : "border-line bg-raised/60 hover:border-line-strong",
                      )}
                    >
                      <span className={cn("grid size-9 place-items-center rounded-xl", sel ? "bg-lime text-lime-ink" : "bg-surface text-ink-muted")}>
                        <Icon className="size-[18px]" />
                      </span>
                      <span>
                        <span className="block text-[14px] font-semibold text-ink">{GOAL_LABELS[g]}</span>
                        <span className="mt-0.5 block text-[12px] leading-snug text-ink-muted">{GOAL_BLURBS[g]}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {errors.fitnessGoal && <p className="mt-2 text-[12px] text-danger">{errors.fitnessGoal}</p>}
            </div>
            <Field label="Training experience" error={errors.experienceLevel} required>
              <div className="space-y-2">
                {EXPERIENCE_LEVELS.map((l) => (
                  <Choice key={l} selected={v.experienceLevel === l} onClick={() => set("experienceLevel", l)} className="h-auto w-full justify-start py-2.5 text-left">
                    <span>
                      <span className="block font-medium">{LEVEL_LABELS[l]}</span>
                      <span className="block text-[12px] font-normal text-ink-muted">{LEVEL_BLURBS[l]}</span>
                    </span>
                  </Choice>
                ))}
              </div>
            </Field>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-6">
            <Field label="Days a week you can train">
              <div className="grid grid-cols-7 gap-1.5">
                {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                  <Choice key={n} selected={v.trainingDaysPerWeek === n} onClick={() => set("trainingDaysPerWeek", n)} className="tabular px-0">
                    {n}
                  </Choice>
                ))}
              </div>
            </Field>
            <Field label="Time per session">
              <div className="grid grid-cols-5 gap-1.5">
                {SESSION_OPTIONS.map((n) => (
                  <Choice key={n} selected={v.sessionMinutes === n} onClick={() => set("sessionMinutes", n)} className="tabular px-0 text-[13px]">
                    {n} min
                  </Choice>
                ))}
              </div>
            </Field>
            <Field label="When do you usually come in?">
              <div className="grid grid-cols-3 gap-2">
                {(["morning", "evening", "any"] as const).map((b) => {
                  const Icon = BATCH_ICONS[b];
                  return (
                    <Choice key={b} selected={v.batch === b} onClick={() => set("batch", b)} className="h-auto flex-col gap-1 py-3">
                      <Icon className="size-4" />
                      <span className="font-medium">{BATCH_LABELS[b]}</span>
                      <span className="text-[11px] font-normal text-ink-muted">{b === "any" ? "Whenever" : batchHoursLabel(b, batchHours)}</span>
                    </Choice>
                  );
                })}
              </div>
            </Field>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-6">
            <Field label="Any injuries or conditions?" hint="Tap all that apply. Skip if none.">
              <div className="flex flex-wrap gap-2">
                {LIMITATION_TAGS.map((t) => {
                  const sel = v.limitationTags.includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={sel}
                      onClick={() =>
                        set("limitationTags", sel ? v.limitationTags.filter((x) => x !== t) : [...v.limitationTags, t as LimitationTag])
                      }
                      className={cn(
                        "rounded-full border px-3 py-1.5 text-[13px] transition-colors",
                        sel ? "border-warning/50 bg-warning/15 text-warning" : "border-line text-ink-muted hover:border-line-strong hover:text-ink",
                      )}
                    >
                      {LIMITATION_LABELS[t]}
                    </button>
                  );
                })}
              </div>
            </Field>
            <div>
              <div className="mb-2 text-[13px] font-medium text-ink-muted">Health questions</div>
              <ul className="divide-y divide-line rounded-2xl border border-line">
                {HEALTH_QUESTIONS.map((q) => (
                  <li key={q.key} className="flex items-center gap-3 px-3.5 py-3">
                    <span className="flex-1 text-[13.5px] leading-snug text-ink">{q.label}</span>
                    <div className="flex shrink-0 rounded-full border border-line p-0.5 text-[12px]">
                      {([false, true] as const).map((ans) => (
                        <button
                          key={String(ans)}
                          type="button"
                          aria-pressed={health[q.key] === ans}
                          onClick={() => setHealth((h) => ({ ...h, [q.key]: ans }))}
                          className={cn(
                            "rounded-full px-3 py-1 font-medium transition-colors",
                            health[q.key] === ans ? (ans ? "bg-warning text-canvas" : "bg-ink text-canvas") : "text-ink-muted",
                          )}
                        >
                          {ans ? "Yes" : "No"}
                        </button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <Field label="Anything else your trainer should know?" htmlFor="notes" hint="Optional">
              <Textarea id="notes" rows={3} value={v.limitations} maxLength={500} onChange={(e) => set("limitations", e.target.value)} />
            </Field>
          </div>
        )}
      </div>

      <FormError message={formError} />

      <div className="mt-6 flex items-center gap-3">
        {step > 0 && (
          <Button variant="outline" size="lg" onClick={() => setStep((s) => s - 1)} disabled={saving}>
            <ArrowLeft /> Back
          </Button>
        )}
        {step < STEPS.length - 1 ? (
          <Button size="lg" className="flex-1" onClick={next}>
            Continue <ArrowRight />
          </Button>
        ) : (
          <Button size="lg" className="flex-1" onClick={finish} loading={saving}>
            Finish setup <Check />
          </Button>
        )}
      </div>
    </div>
  );
}

function Choice({ selected, onClick, className, children }: { selected: boolean; onClick: () => void; className?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        "flex h-11 items-center justify-center rounded-xl border px-3 text-[14px] transition-[border-color,background-color,color,transform] active:scale-[0.98]",
        selected ? "border-lime bg-lime-soft font-semibold text-lime" : "border-line bg-raised/60 text-ink hover:border-line-strong",
        className,
      )}
    >
      {children}
    </button>
  );
}

function Unit({ unit, children }: { unit: string; children: React.ReactNode }) {
  return (
    <div className="relative [&_input]:pr-11">
      {children}
      <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[13px] text-ink-subtle">{unit}</span>
    </div>
  );
}

function BmiCard({ value, weight, target }: { value: number | null; weight: number | null; target: number | null }) {
  if (!value) {
    return <div className="rounded-2xl border border-dashed border-line p-4 text-[13px] text-ink-subtle">Enter your height and weight to see your BMI.</div>;
  }
  const band = bmiBand(value);
  // 15 → 35 mapped onto the bar.
  const pos = Math.min(100, Math.max(0, ((value - 15) / 20) * 100));
  const diff = target && weight ? Math.round((target - weight) * 10) / 10 : null;
  return (
    <div className="rounded-2xl border border-line bg-raised/60 p-4">
      <div className="flex items-baseline justify-between">
        <span className="text-[12px] font-medium uppercase tracking-[0.12em] text-ink-subtle">Your BMI</span>
        <Badge tone={band.tone}>{band.label}</Badge>
      </div>
      <div className="tabular mt-1 font-display text-[40px] font-bold leading-none tracking-[-0.04em]">{value}</div>
      <div className="relative mt-4 h-2 rounded-full bg-[linear-gradient(90deg,var(--color-info)_0%,var(--color-success)_25%,var(--color-success)_50%,var(--color-warning)_60%,var(--color-danger)_100%)] opacity-80">
        <span className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-canvas bg-ink transition-[left] duration-500" style={{ left: `${pos}%` }} />
      </div>
      {diff !== null && diff !== 0 && (
        <p className="mt-3 text-[13px] text-ink-muted">
          Target: <span className="text-ink">{Math.abs(diff)} kg</span> to {diff < 0 ? "lose" : "gain"}.
        </p>
      )}
      <p className="mt-2 text-[11.5px] text-ink-subtle">BMI is a rough guide, not a diagnosis.</p>
    </div>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-3">
      <div className="text-[11px] uppercase tracking-[0.1em] text-ink-subtle">{label}</div>
      <div className="tabular mt-1 text-[17px] font-semibold">{value}</div>
    </div>
  );
}
