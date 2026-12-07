"use client";

import QRCode from "qrcode";
import { Copy, ExternalLink } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError, Input } from "@/components/ui/form";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/shared/dates";
import { formatINR } from "@/shared/money";
import { UTR_PATTERN } from "@/shared/upi";

export type UpiItem = { purpose: "dues"; membershipId: string; label: string } | { purpose: "renewal"; planId: string; label: string };
type Quote = { vpa: string; payeeName: string; amountPaise: number; note: string; link: string };
export type UpiClaim = { id: string; description: string; amountPaise: number; utr: string; status: "pending" | "confirmed" | "rejected"; rejectReason: string | null; createdAt: string };

/**
 * Pay the gym's UPI ID directly: open any UPI app with the amount filled
 * in (or scan the QR from another phone), then send the 12-digit UPI
 * reference so the front desk can match it in their bank app.
 */
export function UpiPayDialog({ item, onClose }: { item: UpiItem; onClose: () => void }) {
  const router = useRouter();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [svg, setSvg] = useState<string | null>(null);
  const [utr, setUtr] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const q = item.purpose === "dues" ? `purpose=dues&membershipId=${item.membershipId}` : `purpose=renewal&planId=${item.planId}`;
    api<Quote>(`/me/payments/upi?${q}`)
      .then(async (r) => {
        setQuote(r);
        setSvg(await QRCode.toString(r.link, { type: "svg", margin: 1, errorCorrectionLevel: "M" }));
      })
      .catch((e) => setError(errorMessage(e)));
  }, [item]);

  const clean = utr.replace(/\s/g, "");
  async function send() {
    setBusy(true);
    setError(null);
    try {
      const body = item.purpose === "dues" ? { purpose: "dues", membershipId: item.membershipId, utr: clean } : { purpose: "renewal", planId: item.planId, utr: clean };
      await api("/me/payments/upi", { body });
      toast.success("Sent. The gym will confirm it and your receipt will appear.");
      onClose();
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={quote ? `Pay ${formatINR(quote.amountPaise)} by UPI` : "Pay by UPI"}
      description={item.label}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void send()} loading={busy} disabled={!UTR_PATTERN.test(clean)}>
            I&apos;ve paid
          </Button>
        </>
      }
    >
      {!quote ? (
        error ? <FormError message={error} /> : <p className="text-sm text-ink-muted">Loading…</p>
      ) : (
        <div className="space-y-4">
          <ol className="space-y-4 text-sm">
            <li>
              <div className="mb-2 font-medium">1. Pay {quote.payeeName}</div>
              <div className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-raised p-4 sm:flex-row sm:items-center">
                {svg && <div className="size-36 shrink-0 rounded-xl bg-white p-2 [&_svg]:size-full" aria-label="UPI QR code" dangerouslySetInnerHTML={{ __html: svg }} />}
                <div className="min-w-0 flex-1 space-y-2 text-center sm:text-left">
                  <div className="tabular text-[22px] font-bold">{formatINR(quote.amountPaise)}</div>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted hover:text-ink"
                    onClick={() => {
                      void navigator.clipboard?.writeText(quote.vpa);
                      toast.success("UPI ID copied");
                    }}
                  >
                    <span className="tabular">{quote.vpa}</span> <Copy className="size-3.5" />
                  </button>
                  <Button asChild size="sm" className="w-full sm:w-auto">
                    <a href={quote.link}>
                      <ExternalLink /> Open UPI app
                    </a>
                  </Button>
                  <p className="text-[12px] text-ink-subtle">On a computer? Scan the code with your phone.</p>
                </div>
              </div>
            </li>
            <li>
              <div className="mb-2 font-medium">2. Send the UPI reference</div>
              <Field label="12-digit UPI reference (UTR)" htmlFor="utr" hint="In your UPI app's payment details. Called UPI Ref No., UTR or Transaction ID.">
                <Input id="utr" inputMode="numeric" autoComplete="off" maxLength={14} placeholder="e.g. 434512345678" value={utr} onChange={(e) => setUtr(e.target.value)} />
              </Field>
            </li>
          </ol>
          <FormError message={error} />
        </div>
      )}
    </Dialog>
  );
}

export function UpiClaimList({ claims }: { claims: UpiClaim[] }) {
  if (claims.length === 0) return null;
  return (
    <Card>
      <CardHeader title="Paid by UPI" />
      <ul className="divide-y divide-line border-t border-line">
        {claims.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm">
            <div className="min-w-0">
              <div>{c.description}</div>
              <div className="text-[12.5px] text-ink-muted">
                {formatDateTime(c.createdAt)} · Ref {c.utr}
                {c.status === "rejected" && c.rejectReason ? <span className="text-danger"> · {c.rejectReason}</span> : null}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="tabular font-medium">{formatINR(c.amountPaise)}</span>
              <Badge tone={c.status === "confirmed" ? "success" : c.status === "rejected" ? "danger" : "warning"}>
                {c.status === "confirmed" ? "Received" : c.status === "rejected" ? "Not found" : "Waiting for gym"}
              </Badge>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
