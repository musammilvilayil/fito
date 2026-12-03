"use client";

import { Plus, Salad, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError, Input, Textarea } from "@/components/ui/form";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatDate } from "@/shared/dates";
import { MEAL_LABELS, type Meal } from "@/shared/schemas/nutrition";
import { NutritionPlanView, type PlanView } from "./plan-view";

type Day = { date: string; calories: number; proteinG: number; entries: number };
type Entry = { id: string; loggedOn: string; meal: Meal; description: string; calories: number; source: "manual" | "ai_photo" | "ai_text" };

/** Trainer view of a member's nutrition: guidance they can edit and the member's recent log. */
export function NutritionCard({ memberId, memberName, plan, week, recent }: { memberId: string; memberName: string; plan: PlanView | null; week: Day[]; recent: Entry[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const logged = week.filter((d) => d.entries > 0);
  const avg = logged.length ? Math.round(logged.reduce((s, d) => s + d.calories, 0) / logged.length) : null;
  const avgProtein = logged.length ? Math.round(logged.reduce((s, d) => s + d.proteinG, 0) / logged.length) : null;

  async function archive() {
    setRemoving(true);
    try {
      await api(`/members/${memberId}/nutrition`, { method: "DELETE" });
      toast.success("Guidance removed");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRemoving(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Nutrition"
        description={logged.length ? `Logged food on ${logged.length} of the last 7 days · avg ${avg} kcal, ${avgProtein} g protein` : "No food logged in the last 7 days"}
        action={
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
            <Plus /> {plan ? "Update guidance" : "Add guidance"}
          </Button>
        }
      />
      <CardBody className="space-y-5">
        {plan ? (
          <div className="space-y-3">
            <NutritionPlanView plan={plan} />
            <Button size="sm" variant="ghost" loading={removing} onClick={() => void archive()}>
              <Trash2 /> Stop showing this guidance
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-3 text-sm text-ink-muted">
            <Salad className="size-4 text-ink-subtle" /> No guidance yet. Targets you set show on {memberName.split(" ")[0]}&apos;s food log.
          </div>
        )}
        {recent.length > 0 && (
          <div>
            <h3 className="mb-1 text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-subtle">Recent food log</h3>
            <ul className="divide-y divide-line text-[13.5px]">
              {recent.slice(0, 8).map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0 truncate">
                    <span className="text-ink-subtle">
                      {formatDate(e.loggedOn)} · {MEAL_LABELS[e.meal]} ·{" "}
                    </span>
                    {e.description}
                  </span>
                  <span className="shrink-0 tabular-nums text-ink-muted">{e.calories} kcal</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardBody>
      {editing && <PlanDialog memberId={memberId} memberName={memberName} plan={plan} onClose={() => setEditing(false)} />}
    </Card>
  );
}

type MealRow = { name: string; time: string; items: string };

function PlanDialog({ memberId, memberName, plan, onClose }: { memberId: string; memberName: string; plan: PlanView | null; onClose: () => void }) {
  const router = useRouter();
  const [v, setV] = useState({
    title: plan?.title ?? "",
    dailyCalories: plan?.dailyCalories?.toString() ?? "",
    proteinG: plan?.proteinG?.toString() ?? "",
    carbsG: plan?.carbsG?.toString() ?? "",
    fatG: plan?.fatG?.toString() ?? "",
    guidance: plan?.guidance ?? "",
  });
  const [meals, setMeals] = useState<MealRow[]>(plan?.meals.map((m) => ({ name: m.name, time: m.time ?? "", items: m.items })) ?? []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((s) => ({ ...s, [k]: e.target.value }));
  const setMeal = (i: number, k: keyof MealRow, value: string) => setMeals((rows) => rows.map((r, idx) => (idx === i ? { ...r, [k]: value } : r)));

  async function save() {
    setSaving(true);
    setError(null);
    setFieldErrors({});
    try {
      await api(`/members/${memberId}/nutrition`, { body: { ...v, meals: meals.filter((m) => m.name.trim() || m.items.trim()).map((m) => ({ ...m, time: m.time || null })) } });
      toast.success(`Guidance saved. ${memberName.split(" ")[0]} has been notified.`);
      onClose();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) setFieldErrors(err.fieldErrors);
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      size="lg"
      title={`Nutrition guidance for ${memberName}`}
      description="Replaces any earlier guidance. Keep it practical; for medical conditions, refer them to a dietitian or doctor."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={saving} onClick={() => void save()}>
            Save and notify
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Title" htmlFor="np-title" error={fieldErrors.title}>
          <Input id="np-title" maxLength={80} value={v.title} onChange={set("title")} placeholder="e.g. Lean bulk, phase 1" />
        </Field>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Calories / day" htmlFor="np-cal" error={fieldErrors.dailyCalories}>
            <Input id="np-cal" type="number" inputMode="numeric" value={v.dailyCalories} onChange={set("dailyCalories")} placeholder="Optional" />
          </Field>
          <Field label="Protein (g)" htmlFor="np-p" error={fieldErrors.proteinG}>
            <Input id="np-p" type="number" inputMode="numeric" value={v.proteinG} onChange={set("proteinG")} placeholder="Optional" />
          </Field>
          <Field label="Carbs (g)" htmlFor="np-c" error={fieldErrors.carbsG}>
            <Input id="np-c" type="number" inputMode="numeric" value={v.carbsG} onChange={set("carbsG")} placeholder="Optional" />
          </Field>
          <Field label="Fat (g)" htmlFor="np-f" error={fieldErrors.fatG}>
            <Input id="np-f" type="number" inputMode="numeric" value={v.fatG} onChange={set("fatG")} placeholder="Optional" />
          </Field>
        </div>
        <Field label="Guidance" htmlFor="np-guidance" error={fieldErrors.guidance}>
          <Textarea id="np-guidance" rows={5} maxLength={2000} value={v.guidance} onChange={set("guidance")} placeholder="e.g. Protein at every meal. Swap evening fried snacks for sprouts or fruit. 3 litres of water a day." />
        </Field>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium text-ink-muted">Meal pattern (optional)</span>
            {meals.length < 8 && (
              <Button size="sm" variant="ghost" onClick={() => setMeals((m) => [...m, { name: "", time: "", items: "" }])}>
                <Plus /> Add meal
              </Button>
            )}
          </div>
          {meals.map((m, i) => (
            <div key={i} className="grid grid-cols-[1fr_6rem_auto] gap-2 rounded-2xl border border-line p-3 sm:grid-cols-[9rem_6rem_1fr_auto]">
              <Input aria-label={`Meal ${i + 1} name`} placeholder="Breakfast" maxLength={40} value={m.name} onChange={(e) => setMeal(i, "name", e.target.value)} />
              <Input aria-label={`Meal ${i + 1} time`} placeholder="8 am" maxLength={20} value={m.time} onChange={(e) => setMeal(i, "time", e.target.value)} />
              <Textarea aria-label={`Meal ${i + 1} foods`} rows={1} placeholder="Oats with milk, 2 boiled eggs" maxLength={400} value={m.items} onChange={(e) => setMeal(i, "items", e.target.value)} className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto" />
              <Button variant="ghost" size="icon" aria-label={`Remove meal ${i + 1}`} onClick={() => setMeals((rows) => rows.filter((_, idx) => idx !== i))} className="col-start-3 row-start-1 sm:col-start-auto">
                <Trash2 />
              </Button>
            </div>
          ))}
          {Object.entries(fieldErrors).some(([k]) => k.startsWith("meals")) && <p className="text-[12px] text-danger">Each meal needs a name and what to eat.</p>}
        </div>
        <FormError message={error && Object.keys(fieldErrors).length === 0 ? error : null} />
      </div>
    </Dialog>
  );
}
