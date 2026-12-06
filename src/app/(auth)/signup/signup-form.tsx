"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormError, Input } from "@/components/ui/form";
import { api, errorMessage } from "@/lib/api";
import { fieldError, useApiForm } from "@/lib/use-api-form";
import { memberSignupSchema, type MemberSignupInput } from "@/shared/schemas/auth";
import { StepDots } from "../step-dots";
import { VerifyStep, type Contact, type Proofs } from "../verify-step";

export type GooglePrefill = { email: string; fullName: string; proof: string } | null;

export function SignupForm({
  add = false,
  google = null,
  intro,
  smsEnabled = true,
}: {
  add?: boolean;
  google?: GooglePrefill;
  intro?: React.ReactNode;
  smsEnabled?: boolean;
}) {
  const router = useRouter();
  const { form, formError, run, errors, submitting } = useApiForm(memberSignupSchema, {
    fullName: google?.fullName ?? "",
    phone: "",
    email: google?.email ?? "",
    password: "",
  });
  const reg = form.register;
  const [step, setStep] = useState<{ values: MemberSignupInput; contacts: Contact[] } | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);

  const finish = useCallback(
    async (proofs: Proofs) => {
      if (!step) return;
      setFinishing(true);
      setFinishError(null);
      try {
        await api(add ? "/auth/signup?add=1" : "/auth/signup", {
          body: { ...step.values, phoneProof: proofs.phoneProof, emailProof: google ? google.proof : proofs.emailProof },
        });
        router.replace("/join");
        router.refresh();
      } catch (err) {
        setFinishError(errorMessage(err));
        setFinishing(false);
      }
    },
    [add, google, router, step],
  );

  if (step) {
    return (
      <div>
        <StepDots step={2} total={2} label="Verify it's you" />
        <VerifyStep contacts={step.contacts} onVerified={finish} onBack={() => setStep(null)} finishing={finishing} finishError={finishError} />
      </div>
    );
  }

  return (
    <>
      {intro}
      <form
        method="post"
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async (values) => {
            const contacts: Contact[] = smsEnabled ? [{ channel: "sms", value: String(values.phone) }] : [];
            // A Google email is already verified.
            if (values.email && !google) contacts.push({ channel: "email", value: String(values.email) });
            if (contacts.length === 0) {
              // Nothing to verify by code (SMS not set up yet, no email or a Google email).
              await api(add ? "/auth/signup?add=1" : "/auth/signup", { body: { ...values, emailProof: google?.proof } });
              router.replace("/join");
              router.refresh();
              return;
            }
            setStep({ values, contacts });
          });
        }}
      >
        <StepDots step={1} total={2} label="Your details" />
        <Field label="Your name" htmlFor="fullName" required error={fieldError(errors, "fullName")}>
          <Input id="fullName" autoComplete="name" aria-invalid={!!errors.fullName} {...reg("fullName")} />
        </Field>
        <Field
          label="Mobile number"
          htmlFor="phone"
          required
          error={fieldError(errors, "phone")}
          hint={smsEnabled ? "We'll text you a code to confirm it" : "Used to sign in and by your gym to reach you"}
        >
          <Input id="phone" type="tel" autoComplete="tel" placeholder="98470 12345" aria-invalid={!!errors.phone} {...reg("phone")} />
        </Field>
        <Field
          label="Email"
          htmlFor="email"
          error={fieldError(errors, "email")}
          hint={google ? "Verified by Google" : "Optional. If you add one, we'll email you a code too"}
        >
          <Input id="email" type="email" autoComplete="email" readOnly={Boolean(google)} aria-invalid={!!errors.email} {...reg("email")} />
        </Field>
        <Field label="Password" htmlFor="password" required error={fieldError(errors, "password")} hint="At least 8 characters">
          <Input id="password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} {...reg("password")} />
        </Field>
        <FormError message={formError} />
        <Button type="submit" size="lg" className="shimmer relative w-full overflow-hidden" loading={submitting}>
          Create account
        </Button>
      </form>
    </>
  );
}
