import type { LucideIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/cn";

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="mb-7 flex flex-col gap-4 border-b border-line pb-6 sm:mb-9 sm:flex-row sm:items-end sm:justify-between sm:pb-7">
      <div className="min-w-0">
        {eyebrow && <div className="eyebrow mb-3">{eyebrow}</div>}
        <h1 className="text-[30px] font-bold leading-[1.02] tracking-[-0.035em] text-ink sm:text-[40px]">{title}</h1>
        {description && <p className="mt-2.5 max-w-2xl text-[15px] leading-relaxed text-ink-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "default",
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: LucideIcon;
  tone?: "default" | "lime" | "warning" | "danger";
  className?: string;
}) {
  return (
    <div className={cn("surface relative min-w-0 overflow-hidden rounded-[var(--radius-card)] border p-4 sm:p-5", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11.5px] font-semibold uppercase tracking-[0.14em] text-ink-muted">{label}</span>
        {Icon && (
          <span
            className={cn(
              "grid size-8 shrink-0 place-items-center rounded-full",
              tone === "lime" && "bg-lime-soft text-lime",
              tone === "warning" && "bg-warning/12 text-warning",
              tone === "danger" && "bg-danger/10 text-danger",
              tone === "default" && "bg-hover text-ink-subtle",
            )}
            aria-hidden
          >
            <Icon className="size-4" />
          </span>
        )}
      </div>
      <div className="tabular mt-4 font-display text-[30px] font-bold leading-none tracking-[-0.03em] text-ink sm:text-[36px]">{value}</div>
      {hint && <div className="mt-2 truncate text-[12px] text-ink-subtle">{hint}</div>}
    </div>
  );
}

export function Avatar({ name, size = 36, className }: { name: string; size?: number; className?: string }) {
  const parts = name.trim().split(/\s+/);
  const letters = ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1]![0] : "")).toUpperCase() || "?";
  // Stable hue from the name so avatars are easy to tell apart.
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  // [light, dark] pairs: a pastel behind dark text, or a deep tint behind light text.
  const hues = [
    ["#d3eee2", "#1d3a2f"],
    ["#d9e7f7", "#1f2d44"],
    ["#e7def6", "#2d2546"],
    ["#fbe1cf", "#44291c"],
    ["#f4e6c4", "#3d3318"],
    ["#f6d9e1", "#43202b"],
  ];
  const [light, dark] = hues[hash % hues.length]!;
  return (
    <span
      className={cn("inline-grid shrink-0 place-items-center rounded-full bg-[var(--av-l)] font-semibold text-ink dark:bg-[var(--av-d)]", className)}
      style={{ width: size, height: size, fontSize: size * 0.36, "--av-l": light, "--av-d": dark } as CSSProperties}
      aria-hidden
    >
      {letters}
    </span>
  );
}
