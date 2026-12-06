"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormError, Input } from "@/components/ui/form";
import { api, errorMessage } from "@/lib/api";
import { fieldError, useApiForm } from "@/lib/use-api-form";
import { registerSchema, type RegisterInput } from "@/shared/schemas/auth";
import type { GooglePrefill } from "../signup/signup-form";
import { StepDots } from "../step-dots";
import { VerifyStep, type Contact, type Proofs } from "../verify-step";

export function RegisterForm({
  needsCode,
  google = null,
  intro,
  smsEnabled = true,
}: {
  needsCode: boolean;
  google?: GooglePrefill;
  intro?: React.ReactNode;
  smsEnabled?: boolean;
}) {
  const router = useRouter();
  const { form, formError, run, errors, submitting } = useApiForm(registerSchema, {
    fullName: google?.fullName ?? "",
    email: google?.email ?? "",
    phone: "",
    password: "",
    gymName: "",
    city: "",
    accessCode: "",
  });
  const reg = form.register;
  const [step, setStep] = useState<{ values: RegisterInput; contacts: Contact[] } | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);

  const finish = useCallback(
    async (proofs: Proofs) => {
      if (!step) return;
      setFinishing(true);
      setFinishError(null);
      try {
        await api("/auth/register", {
          body: { ...step.values, phoneProof: proofs.phoneProof, emailProof: google ? google.proof : proofs.emailProof },
        });
        router.replace("/dashboard");
        router.refresh();
      } catch (err) {
        setFinishError(errorMessage(err));
        setFinishing(false);
      }
    },
    [google, router, step],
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
            const contacts: Contact[] = [];
            if (values.phone && smsEnabled) contacts.push({ channel: "sms", value: String(values.phone) });
            if (values.email && !google) contacts.push({ channel: "email", value: String(values.email) });
            if (contacts.length === 0) {
              // Only a Google email: nothing more to verify.
              setStep(null);
              setFinishing(true);
              try {
                await api("/auth/register", { body: { ...values, emailProof: google?.proof } });
                router.replace("/dashboard");
                router.refresh();
              } finally {
                setFinishing(false);
              }
              return;
            }
            setStep({ values, contacts });
          });
        }}
      >
        <StepDots step={1} total={2} label="Your gym" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Gym name" htmlFor="gymName" required error={fieldError(errors, "gymName")}>
            <Input id="gymName" placeholder="Iron Paradise Fitness" aria-invalid={!!errors.gymName} {...reg("gymName")} />
          </Field>
          <Field label="City" htmlFor="city" required error={fieldError(errors, "city")}>
            <Input id="city" placeholder="Kochi" aria-invalid={!!errors.city} {...reg("city")} />
          </Field>
        </div>
        <Field label="Your name" htmlFor="fullName" required error={fieldError(errors, "fullName")}>
          <Input id="fullName" autoComplete="name" aria-invalid={!!errors.fullName} {...reg("fullName")} />
        </Field>
        <Field
          label="Mobile number"
          htmlFor="phone"
          error={fieldError(errors, "phone")}
          hint={smsEnabled ? "Used to sign in. We'll text you a code" : "Used to sign in"}
        >
          <Input id="phone" type="tel" autoComplete="tel" placeholder="98470 12345" aria-invalid={!!errors.phone} {...reg("phone")} />
        </Field>
        <Field
          label="Email"
          htmlFor="email"
          error={fieldError(errors, "email")}
          hint={google ? "Verified by Google" : "Optional if you added a mobile number. We'll email you a code"}
        >
          <Input id="email" type="email" autoComplete="email" readOnly={Boolean(google)} aria-invalid={!!errors.email} {...reg("email")} />
        </Field>
        <Field label="Password" htmlFor="password" required error={fieldError(errors, "password")} hint="At least 8 characters">
          <Input id="password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} {...reg("password")} />
        </Field>
        {needsCode && (
          <Field
            label="Access code"
            htmlFor="accessCode"
            required
            error={fieldError(errors, "accessCode")}
            hint="FITO is in pilot. Ask the FITO team for a code."
          >
            <Input id="accessCode" autoComplete="off" {...reg("accessCode")} />
          </Field>
        )}
        <FormError message={formError} />
        <Button type="submit" size="lg" className="shimmer relative w-full overflow-hidden" loading={submitting || finishing}>
          Create gym account
        </Button>
      </form>
    </>
  );
}
