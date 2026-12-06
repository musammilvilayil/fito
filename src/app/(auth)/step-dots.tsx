import { cn } from "@/lib/cn";

/** "Step 1 of 2 · Your details" with a small progress bar. */
export function StepDots({ step, total, label }: { step: number; total: number; label: string }) {
  return (
    <div className="mb-5">
      <div className="flex items-center justify-between text-[12px] font-medium uppercase tracking-[0.12em]">
        <span className="text-lime">{label}</span>
        <span className="text-ink-subtle">
          Step {step} of {total}
        </span>
      </div>
      <div className="mt-2 flex gap-1.5" aria-hidden>
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={cn("h-1 flex-1 rounded-full transition-colors duration-500", i < step ? "bg-lime" : "bg-line")} />
        ))}
      </div>
    </div>
  );
}
