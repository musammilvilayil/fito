"use client";

import { Check, Mail, MessageSquareText } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { OtpInput } from "@/components/fx/otp-input";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";

export type Contact = { channel: "email" | "sms"; value: string };
export type Proofs = { emailProof?: string; phoneProof?: string };

type Challenge = { challengeId: string; sentTo: string; resendInSeconds: number };
type Row = {
  status: "sending" | "sent" | "checking" | "verified" | "failed";
  challenge?: Challenge;
  code: string;
  error?: string | null;
  proof?: string;
  resendAt?: number;
};

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

/**
 * Sign-up step 2: sends a code to each contact, checks each code as it's
 * typed, and calls `onVerified` with the proofs once every contact is done.
 */
export function VerifyStep({
  contacts,
  onVerified,
  onBack,
  finishing,
  finishError,
}: {
  contacts: Contact[];
  onVerified: (proofs: Proofs) => void;
  onBack: () => void;
  finishing: boolean;
  finishError: string | null;
}) {
  const [rows, setRows] = useState<Record<string, Row>>(() => Object.fromEntries(contacts.map((c) => [c.channel, { status: "sending", code: "" }])));
  const started = useRef(false);
  const done = useRef(false);
  const now = useNow(true);

  const patch = useCallback((channel: string, p: Partial<Row>) => setRows((r) => ({ ...r, [channel]: { ...r[channel]!, ...p } })), []);

  const send = useCallback(
    async (c: Contact) => {
      patch(c.channel, { status: "sending", error: null, code: "" });
      try {
        const ch = await api<Challenge>("/auth/otp/send", { body: { channel: c.channel, destination: c.value } });
        patch(c.channel, { status: "sent", challenge: ch, resendAt: Date.now() + ch.resendInSeconds * 1000 });
      } catch (err) {
        patch(c.channel, { status: "failed", error: errorMessage(err) });
      }
    },
    [patch],
  );

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      for (const c of contacts) await send(c);
    })();
  }, [contacts, send]);

  async function check(c: Contact, code: string) {
    const row = rows[c.channel];
    if (!row?.challenge) return;
    patch(c.channel, { status: "checking", error: null });
    try {
      const { proof } = await api<{ proof: string }>("/auth/otp/verify", { body: { challengeId: row.challenge.challengeId, code } });
      patch(c.channel, { status: "verified", proof });
    } catch (err) {
      patch(c.channel, { status: "sent", error: errorMessage(err), code: "" });
    }
  }

  const allVerified = contacts.every((c) => rows[c.channel]?.status === "verified");
  useEffect(() => {
    if (!allVerified || done.current) return;
    done.current = true;
    onVerified({
      emailProof: rows.email?.proof,
      phoneProof: rows.sms?.proof,
    });
  }, [allVerified, rows, onVerified]);

  return (
    <div className="space-y-5">
      {contacts.map((c, idx) => {
        const row = rows[c.channel]!;
        const Icon = c.channel === "email" ? Mail : MessageSquareText;
        const wait = row.resendAt ? Math.max(0, Math.ceil((row.resendAt - now) / 1000)) : 0;
        const verified = row.status === "verified";
        return (
          <div key={c.channel} className={cn("rounded-2xl border p-4 transition-colors", verified ? "border-lime/40 bg-lime-soft" : "border-line bg-surface")}>
            <div className="mb-3 flex items-start gap-3">
              <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", verified ? "bg-lime text-lime-ink" : "bg-raised text-ink-muted")}>
                {verified ? <Check className="size-4" /> : <Icon className="size-4" />}
              </span>
              <div className="min-w-0 text-[13.5px] leading-snug">
                <div className="font-medium text-ink">{c.channel === "email" ? "Email code" : "SMS code"}</div>
                <div className="truncate text-ink-muted">
                  {row.status === "sending"
                    ? "Sending…"
                    : verified
                      ? `${row.challenge?.sentTo ?? c.value} verified`
                      : row.challenge
                        ? `Sent to ${row.challenge.sentTo}`
                        : c.value}
                </div>
              </div>
            </div>
            {!verified && row.status !== "failed" && (
              <>
                <OtpInput
                  value={row.code}
                  onChange={(v) => patch(c.channel, { code: v, error: null })}
                  onComplete={(v) => void check(c, v)}
                  error={row.error}
                  disabled={row.status !== "sent"}
                  autoFocus={idx === 0}
                  label={c.channel === "email" ? "Email code" : "SMS code"}
                />
                <div className="mt-2.5 text-[12.5px] text-ink-subtle">
                  {row.status === "checking" ? (
                    "Checking…"
                  ) : wait > 0 ? (
                    `Didn't get it? You can resend in ${wait}s`
                  ) : (
                    <button type="button" className="font-medium text-lime hover:underline" onClick={() => void send(c)}>
                      Resend code
                    </button>
                  )}
                </div>
              </>
            )}
            {row.status === "failed" && (
              <div className="space-y-2">
                <FormError message={row.error ?? "Couldn't send the code."} />
                <button type="button" className="text-[13px] font-medium text-lime hover:underline" onClick={() => void send(c)}>
                  Try again
                </button>
              </div>
            )}
          </div>
        );
      })}
      <FormError message={finishError} />
      <div className="flex items-center justify-between gap-3">
        <Button type="button" variant="ghost" onClick={onBack} disabled={finishing}>
          Back
        </Button>
        {finishing && <span className="text-[13px] text-ink-muted">Creating your account…</span>}
        {!finishing && finishError && (
          <Button type="button" onClick={() => onVerified({ emailProof: rows.email?.proof, phoneProof: rows.sms?.proof })}>
            Try again
          </Button>
        )}
      </div>
    </div>
  );
}
