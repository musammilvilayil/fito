import { cn } from "@/lib/cn";

export type DayBar = { label: string; date: string; minutes: number; estimated: boolean; isToday: boolean };

/**
 * Minutes at the gym per day this week. Bars are at most 24px wide with a
 * 4px rounded top on one baseline; today's bar is the coral highlight. Each
 * bar has a text equivalent, and the whole chart has a summary label.
 */
export function WeekBars({ days, className }: { days: DayBar[]; className?: string }) {
  const max = Math.max(60, ...days.map((d) => d.minutes));
  const visits = days.filter((d) => d.minutes > 0);
  const summary = visits.length
    ? `This week: ${visits.length} visit${visits.length === 1 ? "" : "s"}, ${visits.map((d) => `${d.label} ${d.minutes} min`).join(", ")}`
    : "No visits yet this week";
  return (
    <div className={cn("flex h-28 items-end justify-between gap-1.5", className)} role="img" aria-label={summary}>
      {days.map((d) => {
        const h = d.minutes > 0 ? Math.max(14, Math.round((d.minutes / max) * 84)) : 6;
        return (
          <div key={d.date} className="flex min-w-0 flex-1 flex-col items-center gap-1.5" title={d.minutes ? `${d.minutes} min${d.estimated ? " (estimated)" : ""}` : "No visit"}>
            <div
              className={cn("w-full max-w-6 rounded-t-[4px]", d.minutes === 0 ? "rounded-b-[4px] bg-sunken" : d.isToday ? "bg-coral" : "bg-mint")}
              style={{ height: h }}
            />
            <span className={cn("text-[11px] font-medium", d.isToday ? "text-ink" : "text-ink-subtle")}>{d.label}</span>
          </div>
        );
      })}
    </div>
  );
}
