import { formatDate } from "@/shared/dates";

export type PlanView = {
  title: string;
  trainerName: string;
  dailyCalories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  guidance: string;
  meals: { name: string; time: string | null; items: string }[];
  createdAt: Date | string;
};

/** Trainer nutrition guidance: targets, advice and the meal pattern. */
export function NutritionPlanView({ plan }: { plan: PlanView }) {
  const targets = [
    plan.dailyCalories != null && `${plan.dailyCalories} kcal`,
    plan.proteinG != null && `${plan.proteinG} g protein`,
    plan.carbsG != null && `${plan.carbsG} g carbs`,
    plan.fatG != null && `${plan.fatG} g fat`,
  ].filter(Boolean);
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-[17px] font-semibold">{plan.title}</h3>
        <p className="text-[12.5px] text-ink-subtle">
          From {plan.trainerName} · {formatDate(new Date(plan.createdAt).toISOString().slice(0, 10))}
        </p>
      </div>
      {targets.length > 0 && <p className="text-[13.5px] font-medium">Daily target: {targets.join(" · ")}</p>}
      <p className="whitespace-pre-line text-[14px] leading-relaxed text-ink-muted">{plan.guidance}</p>
      {plan.meals.length > 0 && (
        <ol className="divide-y divide-line border-y border-line">
          {plan.meals.map((m, i) => (
            <li key={i} className="grid grid-cols-[6.5rem_1fr] gap-3 py-2.5 text-[13.5px]">
              <div>
                <div className="font-medium">{m.name}</div>
                {m.time && <div className="text-[12px] text-ink-subtle">{m.time}</div>}
              </div>
              <div className="whitespace-pre-line text-ink-muted">{m.items}</div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
