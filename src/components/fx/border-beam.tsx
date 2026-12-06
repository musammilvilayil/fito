import type { CSSProperties } from "react";
import { cn } from "@/lib/cn";

/**
 * A light that travels around a card's border (Magic UI's Border Beam
 * pattern, written for FITO's tokens). Put it inside a `relative` element
 * with a border radius; it inherits the radius and never blocks clicks.
 * Hidden for people who prefer reduced motion.
 */
export function BorderBeam({
  size = 180,
  duration = 9,
  delay = 0,
  colorFrom = "var(--color-lime)",
  colorTo = "transparent",
  className,
}: {
  size?: number;
  duration?: number;
  delay?: number;
  colorFrom?: string;
  colorTo?: string;
  className?: string;
}) {
  return (
    <div
      aria-hidden
      style={
        {
          "--beam-size": `${size}px`,
          "--beam-duration": `${duration}s`,
          "--beam-delay": `-${delay}s`,
          "--beam-from": colorFrom,
          "--beam-to": colorTo,
        } as CSSProperties
      }
      className={cn(
        "pointer-events-none absolute inset-0 rounded-[inherit] border border-transparent motion-reduce:hidden",
        "[mask-clip:padding-box,border-box] [mask-composite:intersect] [mask-image:linear-gradient(transparent,transparent),linear-gradient(#000,#000)]",
        className,
      )}
    >
      <div className="beam-dot absolute aspect-square w-[var(--beam-size)] bg-gradient-to-l from-[var(--beam-from)] via-[var(--beam-from)]/60 to-[var(--beam-to)] [offset-anchor:90%_50%] [offset-path:rect(0_auto_auto_0_round_var(--beam-size))]" />
    </div>
  );
}
