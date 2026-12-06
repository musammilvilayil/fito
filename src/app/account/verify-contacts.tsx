"use client";

import { BadgeCheck, Mail, MessageSquareText } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { OtpInput } from "@/components/fx/otp-input";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";

type Status = { email: string | null; phone: string | null; emailVerified: boolean; phoneVerified: boolean; google: boolean };
type Challenge = { challengeId: string; sentTo: string };

/** Account → verify the email and mobile number with a one-time code. */
export function VerifyContacts({ initial, phoneLabel }: { initial: Status; phoneLabel: string | null }) {
  const [status, setStatus] = useState(initial);
  const [open, setOpen] = useState<{ channel: "email" | "sms"; challenge: Challenge } | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function send(channel: "email" | "sms") {
    setBusy(channel);
    setError(null);
    try {
      const challenge = await api<Challenge>("/auth/verify-contact/send", { body: { channel } });
      setOpen({ channel, challenge });
      setCode("");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function confirm(value: string) {
    if (!open) return;
    setBusy("confirm");
    try {
      const next = await api<Status>("/auth/verify-contact/confirm", { body: { challengeId: open.challenge.challengeId, code: value } });
      setStatus(next);
      setOpen(null);
      toast.success(open.channel === "email" ? "Email verified" : "Mobile number verified");
    } catch (err) {
      setError(errorMessage(err));
      setCode("");
    } finally {
      setBusy(null);
    }
  }

  const rows = [
    { channel: "sms" as const, icon: MessageSquareText, label: "Mobile number", value: phoneLabel, verified: status.phoneVerified },
    { channel: "email" as const, icon: Mail, label: "Email", value: status.email, verified: status.emailVerified },
  ].filter((r) => r.value);

  if (rows.length === 0) return null;
  return (
    <Card className="mb-6">
      <CardHeader title="Verification" />
      <CardBody className="space-y-3 text-sm">
        {rows.map(({ channel, icon: Icon, label, value, verified }) => (
          <div key={channel} className="rounded-xl border border-line p-3.5">
            <div className="flex items-center gap-3">
              <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", verified ? "bg-lime-soft text-lime" : "bg-raised text-ink-muted")}>
                {verified ? <BadgeCheck className="size-4" /> : <Icon className="size-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-ink-muted">{label}</div>
                <div className="truncate font-medium">{value}</div>
              </div>
              {verified ? (
                <span className="rounded-full bg-lime-soft px-2.5 py-1 text-[12px] font-medium text-lime">Verified</span>
              ) : open?.channel !== channel ? (
                <Button size="sm" variant="soft" loading={busy === channel} onClick={() => void send(channel)}>
                  Verify
                </Button>
              ) : null}
            </div>
            {open?.channel === channel && (
              <div className="mt-4 space-y-2.5">
                <p className="text-[13px] text-ink-muted">Enter the code we sent to {open.challenge.sentTo}.</p>
                <OtpInput value={code} onChange={(v) => (setCode(v), setError(null))} onComplete={(v) => void confirm(v)} error={error} disabled={busy === "confirm"} autoFocus />
                <div className="flex gap-3 text-[12.5px]">
                  <button type="button" className="font-medium text-lime hover:underline" onClick={() => void send(channel)}>
                    Resend code
                  </button>
                  <button type="button" className="text-ink-subtle hover:text-ink" onClick={() => setOpen(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
        {status.google && <p className="text-[12.5px] text-ink-subtle">Google sign-in is linked to this account.</p>}
      </CardBody>
    </Card>
  );
}
