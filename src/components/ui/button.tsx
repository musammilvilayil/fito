import { Slot } from "radix-ui";
import { ArrowUpRight, Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

const variants = {
  primary: "bg-lime text-lime-ink font-semibold hover:bg-lime-hover active:brightness-95",
  secondary: "bg-surface text-ink border border-line-strong hover:bg-hover shadow-[var(--shadow-card)]",
  soft: "bg-lime-soft text-lime hover:bg-lime/20",
  ghost: "text-ink-muted hover:text-ink hover:bg-hover",
  outline: "border border-line-strong text-ink hover:bg-hover",
  danger: "bg-danger/12 text-danger border border-danger/30 hover:bg-danger/20",
} as const;

const sizes = {
  sm: "h-8 px-3.5 text-[13px] gap-1.5 rounded-full",
  md: "h-10 px-5 text-sm gap-2 rounded-full",
  lg: "h-12 px-6 text-[15px] gap-2 rounded-full",
  xl: "h-14 px-7 text-[15.5px] gap-2.5 rounded-full",
  icon: "h-9 w-9 rounded-full",
} as const;

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  loading?: boolean;
  asChild?: boolean;
  /** A round arrow chip at the end, for the main call to action on a screen. */
  arrow?: boolean;
};

/** The round arrow chip used on call-to-action buttons and links. */
export function ArrowChip({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "-mr-3 ml-1 grid size-9 shrink-0 place-items-center rounded-full bg-lime-ink/90 text-lime transition-transform duration-300 group-hover/btn:rotate-45",
        "in-data-[variant=secondary]:bg-ink in-data-[variant=secondary]:text-canvas in-data-[variant=outline]:bg-ink in-data-[variant=outline]:text-canvas",
        className,
      )}
    >
      <ArrowUpRight className="!size-4" />
    </span>
  );
}

export function Button({
  variant = "primary",
  size = "md",
  loading,
  asChild,
  arrow,
  className,
  children,
  disabled,
  type,
  ...props
}: ButtonProps) {
  const classes = cn(
    "group/btn inline-flex items-center justify-center whitespace-nowrap font-medium transition-[background-color,border-color,color,box-shadow,filter] duration-150 select-none",
    "disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
    variants[variant],
    sizes[size],
    className,
  );
  if (asChild) {
    return (
      <Slot.Root className={classes} data-variant={variant} {...props}>
        {children}
      </Slot.Root>
    );
  }
  return (
    <button type={type ?? "button"} className={classes} data-variant={variant} disabled={disabled || loading} aria-busy={loading} {...props}>
      {loading && <Loader2 className="animate-spin" aria-hidden />}
      {children}
      {arrow && !loading && <ArrowChip />}
    </button>
  );
}
