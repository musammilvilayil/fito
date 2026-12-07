"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { OtpInput } from "@/components/fx/otp-input";
import { Button } from "@/components/ui/button";
import { Field, FormError, Input } from "@/components/ui/form";
import { api, ApiError, errorMessage } from "@/lib/api";
import { fieldError, useApiForm } from "@/lib/use-api-form";
import { forgotStartSchema } from "@/shared/schemas/auth";
import { StepDots } from "../step-dots";

type Challenge = { challengeId: string; channel: "email"; sentTo: string; resendInSeconds: number };

export function ForgotForm({ initial = "" }: { initial?: string }) {
  const router = useRouter();
  const start = useApiForm(forgotStartSchema, { identifier: initial });
  const [identifier, setIdentifier] = useState("");
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!challenge) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [challenge]);

  async function send(id: string) {
    const ch = await api<Challenge>("/auth/forgot", { body: { identifier: id } });
    setChallenge(ch);
    setResendAt(Date.now() + ch.resendInSeconds * 1000);
    setCode("");
    setCodeError(null);
  }

  if (!challenge) {
    const { form, run, errors, formError, submitting } = start;
    return (
      <form
        method="post"
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async (values) => {
            setIdentifier(values.identifier);
            await send(values.identifier);
          });
        }}
      >
        <StepDots step={1} total={2} label="Find your account" />
        <Field label="Email or mobile number" htmlFor="identifier" error={fieldError(errors, "identifier")} hint="We'll email a 6-digit code to your account's email">
          <Input id="identifier" autoComplete="username" inputMode="email" placeholder="you@example.com or 98470 12345" aria-invalid={!!errors.identifier} {...form.register("identifier")} />
        </Field>
        <FormError message={formError} />
        <Button type="submit" size="lg" className="shimmer relative w-full overflow-hidden" loading={submitting}>
          Send code
        </Button>
      </form>
    );
  }

  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));
  return (
    <form
      method="post"
      noValidate
      className="space-y-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        if (code.length !== 6) return setCodeError("Enter the 6-digit code");
        if (password.length < 8) return setPwError("Use at least 8 characters");
        setBusy(true);
        try {
          await api("/auth/forgot/reset", { body: { challengeId: challenge.challengeId, code, password } });
          router.replace("/go");
          router.refresh();
        } catch (err) {
          if (err instanceof ApiError && err.fieldErrors.code) {
            setCodeError(err.message);
            setCode("");
          } else if (err instanceof ApiError && err.fieldErrors.password) setPwError(err.fieldErrors.password);
          else setError(errorMessage(err));
          setBusy(false);
        }
      }}
    >
      <StepDots step={2} total={2} label="Choose a new password" />
      <p className="text-[14px] leading-relaxed text-ink-muted">
        If an account uses <span className="font-medium text-ink">{identifier}</span>, we emailed a code to{" "}
        <span className="font-medium text-ink">{challenge.sentTo}</span>. It expires in 10 minutes.
      </p>
      <div>
        <label htmlFor="otp" className="mb-1.5 block text-[13px] font-medium text-ink-muted">
          Code
        </label>
        <OtpInput id="otp" value={code} onChange={(v) => (setCode(v), setCodeError(null))} error={codeError} autoFocus />
        <div className="mt-2.5 text-[12.5px] text-ink-subtle">
          {wait > 0 ? (
            `Didn't get it? You can resend in ${wait}s`
          ) : (
            <button type="button" className="font-medium text-lime hover:underline" onClick={() => void send(identifier).catch((err) => setError(errorMessage(err)))}>
              Resend code
            </button>
          )}
        </div>
      </div>
      <Field label="New password" htmlFor="password" required error={pwError ?? undefined} hint="At least 8 characters. You'll be signed out on other devices.">
        <Input id="password" type="password" autoComplete="new-password" value={password} onChange={(e) => (setPassword(e.target.value), setPwError(null))} aria-invalid={!!pwError} />
      </Field>
      <FormError message={error} />
      <div className="flex items-center gap-3">
        <Button type="button" variant="ghost" onClick={() => setChallenge(null)} disabled={busy}>
          Back
        </Button>
        <Button type="submit" size="lg" className="shimmer relative flex-1 overflow-hidden" loading={busy}>
          Reset password and sign in
        </Button>
      </div>
    </form>
  );
}
