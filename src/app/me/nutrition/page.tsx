import { ArrowLeft, ChevronLeft, ChevronRight, Salad } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { Meter, WeekChart } from "@/components/nutrition/week-chart";
import { NutritionPlanView } from "@/components/nutrition/plan-view";
import { inGym } from "@/server/auth/context";
import { requireMemberContext } from "@/server/auth/page";
import { myNutrition } from "@/server/modules/nutrition/service";
import { addDays, formatDate, isISODate } from "@/shared/dates";
import { MEALS, MEAL_LABELS } from "@/shared/schemas/nutrition";
import { AddFood, DeleteEntry } from "./food-logger";

export const metadata: Metadata = { title: "Nutrition" };

const SOURCE_LABELS = { manual: null, ai_photo: "Photo estimate", ai_text: "Estimate" } as const;

export default async function NutritionPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const ctx = await requireMemberContext();
  const { date } = await searchParams;
  const data = await inGym(ctx, (tx) => myNutrition(tx, ctx, date && isISODate(date) ? date : undefined));
  const { plan, entries, day, today } = data;
  const oldest = addDays(today, -30);
  const isToday = day === today;
  const sum = (k: "calories" | "proteinG" | "carbsG" | "fatG") => entries.reduce((s, e) => s + e[k], 0);
  const byMeal = MEALS.map((m) => ({ meal: m, items: entries.filter((e) => e.meal === m) })).filter((g) => g.items.length);
  const dayLabel = isToday ? "Today" : day === addDays(today, -1) ? "Yesterday" : formatDate(day);

  return (
    <div className="space-y-4">
      <Link href="/me" className="inline-flex items-center gap-1.5 px-1 text-[13px] text-ink-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Home
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <div className="eyebrow mb-3">Food & guidance</div>
          <h1 className="font-display text-[32px] font-bold leading-[1.02] tracking-[-0.04em] sm:text-[38px]">Nutrition</h1>
          <p className="text-sm text-ink-muted">{plan ? `Guidance from ${plan.trainerName}, and what you've eaten.` : "Log what you eat. Your trainer can add guidance."}</p>
        </div>
        <AddFood day={day} aiAvailable={data.aiAvailable} />
      </div>

      <Card>
        <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
          {day > oldest ? (
            <Link href={`/me/nutrition?date=${addDays(day, -1)}`} className="grid size-9 place-items-center rounded-full text-ink-muted hover:bg-raised hover:text-ink" aria-label="Previous day">
              <ChevronLeft className="size-5" />
            </Link>
          ) : (
            <span className="size-9" />
          )}
          <h2 className="text-[15px] font-semibold">{dayLabel}</h2>
          {!isToday ? (
            <Link href={addDays(day, 1) === today ? "/me/nutrition" : `/me/nutrition?date=${addDays(day, 1)}`} className="grid size-9 place-items-center rounded-full text-ink-muted hover:bg-raised hover:text-ink" aria-label="Next day">
              <ChevronRight className="size-5" />
            </Link>
          ) : (
            <span className="size-9" />
          )}
        </div>
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Meter label="Calories" value={sum("calories")} target={plan?.dailyCalories ?? null} unit="kcal" />
          <Meter label="Protein" value={sum("proteinG")} target={plan?.proteinG ?? null} unit="g" />
          <Meter label="Carbs" value={sum("carbsG")} target={plan?.carbsG ?? null} unit="g" />
          <Meter label="Fat" value={sum("fatG")} target={plan?.fatG ?? null} unit="g" />
        </CardBody>
        {byMeal.length === 0 ? (
          <EmptyState icon={Salad} title={isToday ? "Nothing logged yet today" : "Nothing logged this day"} description="Add a meal by photo, a quick description, or by hand." className="border-t border-line py-8" />
        ) : (
          <div className="border-t border-line">
            {byMeal.map((g) => (
              <section key={g.meal} className="px-5 py-3">
                <h3 className="text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-subtle">
                  {MEAL_LABELS[g.meal]} · {g.items.reduce((s, e) => s + e.calories, 0)} kcal
                </h3>
                <ul className="divide-y divide-line">
                  {g.items.map((e) => (
                    <li key={e.id} className="flex items-start gap-3 py-2.5 text-[14px]">
                      <div className="min-w-0 flex-1">
                        <div className="font-medium">{e.description}</div>
                        <div className="text-[12.5px] tabular-nums text-ink-muted">
                          {e.calories} kcal · P {e.proteinG} g · C {e.carbsG} g · F {e.fatG} g
                          {SOURCE_LABELS[e.source] && ` · ${SOURCE_LABELS[e.source]}`}
                        </div>
                      </div>
                      <DeleteEntry id={e.id} description={e.description} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader title="Last 7 days" description="Calories per day" />
        <CardBody>
          <WeekChart days={data.week} target={plan?.dailyCalories ?? null} today={today} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Your trainer's guidance" />
        <CardBody>
          {plan ? (
            <NutritionPlanView plan={plan} />
          ) : (
            <p className="text-[14px] text-ink-muted">No guidance yet. Ask your trainer for calorie and protein targets; they&apos;ll show up here and in the bars above.</p>
          )}
        </CardBody>
      </Card>
      <p className="px-1 text-[12px] text-ink-subtle">FITO&apos;s numbers are estimates for everyday tracking, not medical or dietetic advice. Your food log is visible only to you, your trainer and the gym&apos;s managers.</p>
    </div>
  );
}
