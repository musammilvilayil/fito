import type { ReactNode } from "react";

export function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div>
      <div className="surface rounded-[var(--radius-card)] border p-6 sm:p-8">
        <h1 className="text-[30px] font-bold leading-[1.02] tracking-[-0.035em]">{title}</h1>
        {subtitle && <p className="mt-2 text-[14.5px] leading-relaxed text-ink-muted">{subtitle}</p>}
        <div className="mt-7">{children}</div>
      </div>
      {footer && <div className="mt-5 text-center text-sm text-ink-muted">{footer}</div>}
    </div>
  );
}
