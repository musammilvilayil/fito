import type { ReactNode } from "react";
import { BorderBeam } from "@/components/fx/border-beam";

export function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div>
      <div className="surface relative overflow-hidden rounded-[22px] border p-6 shadow-[0_30px_80px_-40px_rgb(184_243_74/0.25)] sm:p-8">
        <div aria-hidden className="pointer-events-none absolute -top-24 right-[-30%] size-64 rounded-full bg-lime/10 blur-3xl" />
        <BorderBeam size={220} duration={10} />
        <BorderBeam size={220} duration={10} delay={5} colorFrom="var(--color-mint)" />
        <div className="relative">
          <h1 className="font-display text-[30px] font-bold leading-[1.02] tracking-[-0.035em]">{title}</h1>
          {subtitle && <p className="mt-2 text-[14.5px] leading-relaxed text-ink-muted">{subtitle}</p>}
          <div className="mt-7">{children}</div>
        </div>
      </div>
      {footer && <div className="mt-5 text-center text-sm text-ink-muted">{footer}</div>}
    </div>
  );
}
