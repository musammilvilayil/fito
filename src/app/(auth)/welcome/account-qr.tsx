"use client";

import QRCode from "qrcode";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api";

/**
 * "Add me to a gym": a short-lived QR the front desk scans to link this
 * account to the gym's register. Refreshes itself before it expires and
 * moves on to the member app once the gym has added them.
 */
export function AccountQr() {
  const router = useRouter();
  const [svg, setSvg] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ code: string; expiresAt: string }>("/auth/account-code", { method: "POST" });
      setCode(r.code);
      setSvg(await QRCode.toString(r.code, { type: "svg", margin: 1, errorCorrectionLevel: "M" }));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void refresh(), 0);
    const renew = setInterval(() => void refresh(), 9 * 60_000);
    // The page sends linked people to their gym; check every few seconds.
    const poll = setInterval(() => router.refresh(), 5000);
    return () => {
      clearTimeout(first);
      clearInterval(renew);
      clearInterval(poll);
    };
  }, [refresh, router]);

  return (
    <div className="rounded-[var(--radius-card)] border border-line bg-surface p-5 text-center">
      <div className="eyebrow justify-center">Add me to a gym</div>
      <p className="mt-3 text-[14px] text-ink-muted">Already a member? Show this to the front desk. They scan it and your membership appears here.</p>
      <div className="mx-auto mt-4 w-full max-w-[240px] rounded-2xl bg-white p-3">
        {svg ? (
          <div role="img" aria-label="Your FITO account QR code" className="aspect-square w-full [&_svg]:h-full [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
        ) : (
          <div className="aspect-square w-full animate-pulse rounded-lg bg-neutral-200" aria-hidden />
        )}
      </div>
      {code && <p className="mt-3 break-all font-mono text-[11px] text-ink-subtle" aria-label="Account code">{code}</p>}
      {error && (
        <div className="mt-3 space-y-2">
          <p role="alert" className="text-sm text-danger">{error}</p>
          <Button size="sm" variant="secondary" onClick={() => void refresh()}>Try again</Button>
        </div>
      )}
      <p className="mt-3 text-[12px] text-ink-subtle">The code changes every 10 minutes and works once.</p>
    </div>
  );
}
