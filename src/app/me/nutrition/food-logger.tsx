"use client";

import { Camera, ImageUp, PenLine, Plus, Sparkles, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import { api, ApiError, errorMessage } from "@/lib/api";
import { FOOD_ESTIMATE_NOTE, MEALS, MEAL_LABELS, type Meal } from "@/shared/schemas/nutrition";

type Item = { name: string; portion: string; calories: number; proteinG: number; carbsG: number; fatG: number };
type Estimate = { summary: string; confidence: "low" | "medium" | "high"; notes: string; items: Item[]; source: "ai_photo" | "ai_text" };
type Draft = { meal: Meal; description: string; calories: string; proteinG: string; carbsG: string; fatG: string };

const CONFIDENCE = { low: { tone: "warning", label: "Low confidence" }, medium: { tone: "info", label: "Medium confidence" }, high: { tone: "success", label: "High confidence" } } as const;

function mealNow(): Meal {
  const h = new Date().getHours();
  if (h < 11) return "breakfast";
  if (h < 16) return "lunch";
  if (h >= 19) return "dinner";
  return "snack";
}

const r1 = (n: number) => String(Math.round(n * 10) / 10);

function draftFrom(items: Item[], meal: Meal, summary: string): Draft {
  const t = items.reduce((s, i) => ({ c: s.c + i.calories, p: s.p + i.proteinG, cb: s.cb + i.carbsG, f: s.f + i.fatG }), { c: 0, p: 0, cb: 0, f: 0 });
  const names = items.map((i) => `${i.name} (${i.portion})`).join(", ");
  return { meal, description: (names || summary).slice(0, 200), calories: String(Math.round(t.c)), proteinG: r1(t.p), carbsG: r1(t.cb), fatG: r1(t.f) };
}

/** Shrinks a photo to at most 1024 px on its longest side, as JPEG base64. */
async function shrinkPhoto(file: File): Promise<{ mimeType: "image/jpeg"; data: string; preview: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("unreadable"));
      el.src = url;
    });
    const scale = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const preview = canvas.toDataURL("image/jpeg", 0.8);
    return { mimeType: "image/jpeg", data: preview.slice(preview.indexOf(",") + 1), preview };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function AddFood({ day, aiAvailable }: { day: string; aiAvailable: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus /> Add food
      </Button>
      {open && <AddFoodDialog day={day} aiAvailable={aiAvailable} onClose={() => setOpen(false)} />}
    </>
  );
}

function AddFoodDialog({ day, aiAvailable, onClose }: { day: string; aiAvailable: boolean; onClose: () => void }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<"choose" | "review">(aiAvailable ? "choose" : "review");
  const [meal, setMeal] = useState<Meal>(mealNow);
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<{ mimeType: "image/jpeg"; data: string; preview: string } | null>(null);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [draft, setDraft] = useState<Draft>({ meal, description: "", calories: "", proteinG: "", carbsG: "", fatG: "" });
  const [busy, setBusy] = useState<"photo" | "estimate" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    setError(null);
    setBusy("photo");
    try {
      setPhoto(await shrinkPhoto(file));
    } catch {
      setError("We couldn't read that photo. Try a JPEG or PNG.");
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function runEstimate() {
    setBusy("estimate");
    setError(null);
    try {
      const r = await api<Estimate>("/me/food-estimate", { body: { description: text.trim() || null, image: photo ? { mimeType: photo.mimeType, data: photo.data } : null } });
      setEstimate(r);
      setDraft(draftFrom(r.items, meal, r.summary));
      setStep("review");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  function removeItem(index: number) {
    if (!estimate) return;
    const items = estimate.items.filter((_, i) => i !== index);
    setEstimate({ ...estimate, items });
    setDraft(draftFrom(items, draft.meal, estimate.summary));
  }

  async function save() {
    setBusy("save");
    setError(null);
    setFieldErrors({});
    try {
      await api("/me/food-logs", {
        body: {
          loggedOn: day,
          meal: draft.meal,
          description: draft.description,
          calories: draft.calories,
          proteinG: draft.proteinG || 0,
          carbsG: draft.carbsG || 0,
          fatG: draft.fatG || 0,
          source: estimate ? estimate.source : "manual",
          aiConfidence: estimate?.confidence ?? null,
        },
      });
      toast.success(`Added to ${MEAL_LABELS[draft.meal].toLowerCase()}`);
      onClose();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) setFieldErrors(err.fieldErrors);
      setError(errorMessage(err));
      setBusy(null);
    }
  }

  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={step === "choose" ? "Add food" : estimate ? "Check the estimate" : "Log food"}
      description={step === "choose" ? "Snap your plate or describe it. You'll check the numbers before anything is saved." : estimate ? FOOD_ESTIMATE_NOTE : undefined}
      footer={
        step === "choose" ? (
          <>
            <Button variant="ghost" onClick={() => setStep("review")}>
              <PenLine /> Enter by hand
            </Button>
            <Button loading={busy === "estimate"} disabled={!photo && text.trim().length < 2} onClick={() => void runEstimate()}>
              <Sparkles /> Estimate
            </Button>
          </>
        ) : (
          <>
            {aiAvailable && (
              <Button
                variant="ghost"
                onClick={() => {
                  setStep("choose");
                  setEstimate(null);
                  setError(null);
                }}
              >
                Back
              </Button>
            )}
            <Button loading={busy === "save"} onClick={() => void save()}>
              Save to log
            </Button>
          </>
        )
      }
    >
      {step === "choose" ? (
        <div className="space-y-4">
          <Field label="Meal" htmlFor="food-meal">
            <Select id="food-meal" value={meal} onChange={(e) => setMeal(e.target.value as Meal)}>
              {MEALS.map((m) => (
                <option key={m} value={m}>
                  {MEAL_LABELS[m]}
                </option>
              ))}
            </Select>
          </Field>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" aria-label="Meal photo" onChange={(e) => void pickPhoto(e.target.files?.[0])} />
          {photo ? (
            <div className="relative overflow-hidden rounded-2xl border border-line">
              {/* eslint-disable-next-line @next/next/no-img-element -- local preview of the photo being estimated */}
              <img src={photo.preview} alt="Your meal" className="max-h-64 w-full object-cover" />
              <Button variant="secondary" size="icon" className="absolute right-2 top-2" aria-label="Remove photo" onClick={() => setPhoto(null)}>
                <X />
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" className="h-20 flex-col gap-1.5 rounded-2xl" loading={busy === "photo"} onClick={() => fileRef.current?.click()}>
                <Camera /> Take or choose a photo
              </Button>
              <div className="flex h-20 flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-line px-3 text-center text-[12.5px] text-ink-muted">
                <ImageUp className="size-4" /> Good light, whole plate in view
              </div>
            </div>
          )}
          <Field label={photo ? "Anything the photo won't show (optional)" : "Or describe it"} htmlFor="food-text" hint="e.g. 2 chapatis, a katori of dal, cooked in 1 tsp ghee">
            <Textarea id="food-text" rows={2} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <p className="text-[12px] text-ink-subtle">Photos are sent to our AI provider only to make the estimate and aren&apos;t stored by FITO.</p>
          <FormError message={error} />
        </div>
      ) : (
        <div className="space-y-4">
          {estimate && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[14px] font-medium">{estimate.summary}</span>
                <Badge tone={CONFIDENCE[estimate.confidence].tone}>{CONFIDENCE[estimate.confidence].label}</Badge>
              </div>
              <ul className="divide-y divide-line rounded-2xl border border-line">
                {estimate.items.map((i, idx) => (
                  <li key={idx} className="flex items-center gap-2 px-3 py-2 text-[13.5px]">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">
                        {i.name} <span className="font-normal text-ink-subtle">· {i.portion}</span>
                      </div>
                      <div className="text-[12px] tabular-nums text-ink-muted">
                        {Math.round(i.calories)} kcal · P {i.proteinG} · C {i.carbsG} · F {i.fatG}
                      </div>
                    </div>
                    <Button variant="ghost" size="icon" aria-label={`Remove ${i.name}`} onClick={() => removeItem(idx)} disabled={estimate.items.length === 1}>
                      <X />
                    </Button>
                  </li>
                ))}
              </ul>
              {estimate.notes && <p className="text-[12.5px] text-ink-muted">{estimate.notes}</p>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Meal" htmlFor="log-meal">
              <Select id="log-meal" value={draft.meal} onChange={(e) => setDraft((d) => ({ ...d, meal: e.target.value as Meal }))}>
                {MEALS.map((m) => (
                  <option key={m} value={m}>
                    {MEAL_LABELS[m]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Calories (kcal)" htmlFor="log-cal" error={fieldErrors.calories}>
              <Input id="log-cal" type="number" inputMode="numeric" min={0} max={5000} value={draft.calories} onChange={set("calories")} />
            </Field>
          </div>
          <Field label="What you ate" htmlFor="log-desc" error={fieldErrors.description}>
            <Textarea id="log-desc" rows={2} maxLength={200} value={draft.description} onChange={set("description")} placeholder="e.g. 2 idli with sambar" />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Protein (g)" htmlFor="log-p" error={fieldErrors.proteinG}>
              <Input id="log-p" type="number" inputMode="decimal" min={0} step="0.1" value={draft.proteinG} onChange={set("proteinG")} />
            </Field>
            <Field label="Carbs (g)" htmlFor="log-c" error={fieldErrors.carbsG}>
              <Input id="log-c" type="number" inputMode="decimal" min={0} step="0.1" value={draft.carbsG} onChange={set("carbsG")} />
            </Field>
            <Field label="Fat (g)" htmlFor="log-f" error={fieldErrors.fatG}>
              <Input id="log-f" type="number" inputMode="decimal" min={0} step="0.1" value={draft.fatG} onChange={set("fatG")} />
            </Field>
          </div>
          {!aiAvailable && <p className="text-[12px] text-ink-subtle">Photo estimates aren&apos;t switched on at your gym, so enter the numbers from the packet or a nutrition app.</p>}
          <FormError message={error && Object.keys(fieldErrors).length === 0 ? error : null} />
        </div>
      )}
    </Dialog>
  );
}

export function DeleteEntry({ id, description }: { id: string; description: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={`Delete ${description}`}
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await api(`/me/food-logs/${id}`, { method: "DELETE" });
          toast.success("Entry removed");
          router.refresh();
        } catch (err) {
          toast.error(errorMessage(err));
          setBusy(false);
        }
      }}
    >
      <Trash2 />
    </Button>
  );
}
