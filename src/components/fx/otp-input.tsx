"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { useRef, type ClipboardEvent, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";

const LENGTH = 6;

/**
 * Six boxes for a one-time code. Typing moves forward, Backspace moves
 * back, pasting fills every box, and phones can autofill the code from the
 * SMS (autocomplete="one-time-code"). Shakes when `error` changes.
 */
export function OtpInput({
  value,
  onChange,
  onComplete,
  error,
  disabled,
  autoFocus,
  label = "6-digit code",
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  onComplete?: (v: string) => void;
  error?: string | null;
  disabled?: boolean;
  autoFocus?: boolean;
  label?: string;
  id?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length: LENGTH }, (_, i) => value[i] ?? "");

  useGSAP(
    () => {
      if (!error || !wrap.current) return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      gsap.fromTo(wrap.current, { x: 0 }, { keyframes: { x: [-8, 8, -6, 6, -3, 0] }, duration: 0.45, ease: "power2.out" });
    },
    { dependencies: [error], scope: wrap },
  );

  function set(next: string, focusIndex?: number) {
    const clean = next.replace(/\D/g, "").slice(0, LENGTH);
    onChange(clean);
    if (focusIndex !== undefined) inputs.current[Math.min(focusIndex, LENGTH - 1)]?.focus();
    if (clean.length === LENGTH) onComplete?.(clean);
  }

  function onInput(i: number, raw: string) {
    const d = raw.replace(/\D/g, "");
    if (!d) return;
    const at = Math.min(i, value.length);
    if (d.length > 1) return set(value.slice(0, at) + d, at + d.length); // autofill / fast typing
    set(value.slice(0, at) + d + value.slice(at + 1), at + 1);
  }

  function onKey(i: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace") {
      e.preventDefault();
      if (i < value.length) set(value.slice(0, i) + value.slice(i + 1), i);
      else if (i > 0) set(value.slice(0, i - 1), i - 1);
    } else if (e.key === "ArrowLeft" && i > 0) inputs.current[i - 1]?.focus();
    else if (e.key === "ArrowRight" && i < LENGTH - 1) inputs.current[i + 1]?.focus();
  }

  function onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData("text").replace(/\D/g, "");
    if (!text) return;
    e.preventDefault();
    set(text, text.length);
  }

  return (
    <div>
      <div ref={wrap} role="group" aria-label={label} className="flex justify-between gap-2 sm:gap-2.5">
        {digits.map((d, i) => (
          <input
            key={i}
            id={i === 0 ? id : undefined}
            ref={(el) => {
              inputs.current[i] = el;
            }}
            value={d}
            inputMode="numeric"
            autoComplete={i === 0 ? "one-time-code" : "off"}
            maxLength={i === 0 ? LENGTH : 1}
            autoFocus={autoFocus && i === 0}
            disabled={disabled}
            aria-label={`Digit ${i + 1}`}
            aria-invalid={Boolean(error)}
            onChange={(e) => onInput(i, e.target.value)}
            onKeyDown={(e) => onKey(i, e)}
            onPaste={onPaste}
            onFocus={(e) => e.target.select()}
            className={cn(
              "h-14 w-full min-w-0 rounded-xl border border-line bg-raised text-center font-display text-[24px] font-semibold tabular-nums text-ink",
              "transition-[border-color,box-shadow,transform] duration-200 focus:-translate-y-0.5 focus:border-lime focus:outline-none focus:ring-4 focus:ring-lime/15",
              d && "border-line-strong",
              error && "border-danger/70 focus:ring-danger/20",
              "disabled:opacity-60",
            )}
          />
        ))}
      </div>
      {error && (
        <p className="mt-2 text-[12px] text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
