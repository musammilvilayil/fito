import { cn } from "@/lib/cn";

type Day = { date: string; calories: number; entries: number };

const WEEKDAY = new Intl.DateTimeFormat("en-IN", { weekday: "short", timeZone: "UTC" });
const weekday = (iso: string) => WEEKDAY.format(new Date(`${iso}T00:00:00Z`));

/**
 * Calories per day for the last 7 days, with the daily target as a dashed
 * reference line. One series, so the heading names it; each bar carries its
 * value for hover and screen readers, and a table backs it up.
 */
export function WeekChart({ days, target, today }: { days: Day[]; target: number | null; today: string }) {
  const max = Math.max(target ?? 0, ...days.map((d) => d.calories), 1) * 1.1;
  const pct = (n: number) => `${(n / max) * 100}%`;
  return (
    <figure>
      <div className="relative flex h-32 items-end gap-[2px] border-b border-line" aria-hidden>
        {target != null && (
          <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-ink-subtle/60" style={{ bottom: pct(target) }}>
            <span className="absolute -top-[18px] right-0 bg-surface pl-1 text-[11px] text-ink-subtle">Target {target}</span>
          </div>
        )}
        {days.map((d) => (
          <div key={d.date} className="group relative flex h-full flex-1 items-end justify-center" title={`${weekday(d.date)}: ${d.calories} kcal`}>
            <div
              className={cn("w-full max-w-9 rounded-t-[4px] transition-colors", d.date === today ? "bg-lime" : "bg-lime/45 group-hover:bg-lime/70", d.calories === 0 && "bg-line")}
              style={{ height: d.calories ? pct(d.calories) : "2px" }}
            />
            <span className="pointer-events-none absolute -top-1 hidden -translate-y-full whitespace-nowrap rounded-md bg-ink px-1.5 py-0.5 text-[11px] text-canvas group-hover:block">
              {d.calories} kcal
            </span>
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-[2px] text-center text-[11px] text-ink-subtle" aria-hidden>
        {days.map((d) => (
          <span key={d.date} className={cn("flex-1", d.date === today && "font-semibold text-ink")}>
            {d.date === today ? "Today" : weekday(d.date)}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>Calories per day, last 7 days{target != null ? `, target ${target}` : ""}</caption>
        <tbody>
          {days.map((d) => (
            <tr key={d.date}>
              <th scope="row">{d.date}</th>
              <td>{d.calories} kcal</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** Eaten vs target for one macro (or calories), as a thin meter. */
export function Meter({ label, value, target, unit }: { label: string; value: number; target: number | null; unit: string }) {
  const over = target != null && value > target;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2 text-[13px]">
        <span className="text-ink-muted">{label}</span>
        <span className="tabular-nums">
          <span className="font-semibold text-ink">{Math.round(value)}</span>
          <span className="text-ink-subtle">{target != null ? ` / ${target} ${unit}` : ` ${unit}`}</span>
        </span>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-line"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={target ?? Math.max(value, 1)}
        aria-valuenow={Math.round(value)}
        aria-valuetext={target != null ? `${Math.round(value)} of ${target} ${unit}` : `${Math.round(value)} ${unit}`}
      >
        {target != null && <div className={cn("h-full rounded-full", over ? "bg-warning" : "bg-lime")} style={{ width: `${Math.min(100, (value / Math.max(target, 1)) * 100)}%` }} />}
      </div>
    </div>
  );
}
