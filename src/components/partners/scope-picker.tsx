"use client";

import { Checkbox } from "@/components/ui/form";
import { PARTNER_SCOPES, PARTNER_SCOPE_INFO, type PartnerScope } from "@/shared/schemas/partners";

/** What I share with a partner: every scope off unless chosen. Health data is never offered. */
export function ScopePicker({ value, onChange, idPrefix }: { value: PartnerScope[]; onChange: (v: PartnerScope[]) => void; idPrefix: string }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1.5 text-[13px] font-medium text-ink-muted">What you share</legend>
      {PARTNER_SCOPES.map((s) => (
        <div key={s} className="rounded-xl border border-line px-3 py-2.5">
          <Checkbox
            id={`${idPrefix}-${s}`}
            checked={value.includes(s)}
            onChange={(e) => onChange(e.target.checked ? [...value, s] : value.filter((x) => x !== s))}
            label={<span className="font-medium">{PARTNER_SCOPE_INFO[s].label}</span>}
          />
          <p className="mt-0.5 pl-[26px] text-[12px] text-ink-muted">{PARTNER_SCOPE_INFO[s].description}</p>
        </div>
      ))}
      <p className="text-[12px] text-ink-subtle">Your health answers, notes and exact weights are never shared. You can change this any time.</p>
    </fieldset>
  );
}

export function scopeSummary(scopes: PartnerScope[]) {
  return scopes.length ? scopes.map((s) => PARTNER_SCOPE_INFO[s].label).join(", ") : "Nothing";
}
