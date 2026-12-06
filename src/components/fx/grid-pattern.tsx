"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { useId, useMemo, useRef } from "react";
import { cn } from "@/lib/cn";

/** Deterministic pseudo-random cells (same markup on server and client). */
function gridCells(squares: number, cols: number, rows: number) {
  const out: (readonly [number, number])[] = [];
  let seed = 7;
  for (let i = 0; i < squares; i++) {
    seed = (seed * 16807) % 2147483647;
    const x = Math.floor((seed / 2147483647) * cols);
    seed = (seed * 16807) % 2147483647;
    const y = Math.floor((seed / 2147483647) * rows);
    out.push([x, y] as const);
  }
  return out;
}

/**
 * A hairline grid where a few squares light up and fade (Magic UI's
 * Animated Grid Pattern idea, driven by GSAP). Decorative only.
 */
export function AnimatedGrid({
  cell = 56,
  squares = 28,
  cols = 26,
  rows = 18,
  intensity = 0.4,
  className,
}: {
  cell?: number;
  squares?: number;
  cols?: number;
  rows?: number;
  /** Brightest a square gets (0–1). Keep it low behind text. */
  intensity?: number;
  className?: string;
}) {
  const id = useId();
  const root = useRef<SVGSVGElement>(null);
  const cells = useMemo(() => gridCells(squares, cols, rows), [squares, cols, rows]);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.utils.toArray<SVGRectElement>("rect[data-sq]").forEach((sq) => {
          gsap.fromTo(
            sq,
            { opacity: 0 },
            { opacity: gsap.utils.random(intensity * 0.35, intensity), duration: gsap.utils.random(1.2, 2.6), repeat: -1, yoyo: true, delay: gsap.utils.random(0, 4), ease: "sine.inOut" },
          );
        });
      });
      return () => mm.revert();
    },
    { scope: root, dependencies: [intensity] },
  );

  return (
    <svg ref={root} aria-hidden className={cn("pointer-events-none absolute inset-0 h-full w-full", className)}>
      <defs>
        <pattern id={`g${id}`} width={cell} height={cell} patternUnits="userSpaceOnUse">
          <path d={`M${cell} 0H0V${cell}`} fill="none" stroke="currentColor" strokeWidth="1" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#g${id})`} />
      {cells.map(([x, y], i) => (
        <rect key={i} data-sq width={cell - 1} height={cell - 1} x={x * cell + 1} y={y * cell + 1} fill="var(--color-lime)" opacity={0} />
      ))}
    </svg>
  );
}
