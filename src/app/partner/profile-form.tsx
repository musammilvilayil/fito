"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import { api } from "@/lib/api";
import { fieldError, useApiForm } from "@/lib/use-api-form";
import { BUSINESS_CATEGORIES, BUSINESS_CATEGORY_LABELS, businessProfileSchema, type BusinessCategoryKey } from "@/shared/schemas/business";

export type BusinessProfileValues = {
  businessName: string;
  category: BusinessCategoryKey;
  description: string;
  city: string;
  serviceArea: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  credentials: string | null;
};

/** Create (onboarding) or edit the public business profile. */
export function BusinessProfileForm({ initial, mode, verified = false }: { initial?: BusinessProfileValues; mode: "create" | "edit"; verified?: boolean }) {
  const router = useRouter();
  const { form, formError, run, errors, submitting } = useApiForm(businessProfileSchema, {
    businessName: initial?.businessName ?? "",
    category: initial?.category ?? "nutritionist",
    description: initial?.description ?? "",
    city: initial?.city ?? "",
    serviceArea: initial?.serviceArea ?? "",
    phone: initial?.phone ?? "",
    email: initial?.email ?? "",
    website: initial?.website ?? "",
    credentials: initial?.credentials ?? "",
  });
  const r = form.register;

  const submit = () =>
    run(async (values) => {
      if (mode === "create") {
        await api("/business", { body: values });
        toast.success("Business profile created");
        router.refresh();
        return;
      }
      const res = await api<{ status: string }>("/business/profile", { body: values });
      toast.success(res.status === "pending_review" && verified ? "Saved. Your name, category or credentials changed, so FITO will verify them again." : "Profile saved");
      router.refresh();
    });

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="grid grid-cols-1 gap-4 sm:grid-cols-2"
    >
      <Field label="Business name" htmlFor="bp-name" required error={fieldError(errors, "businessName")}>
        <Input id="bp-name" maxLength={100} autoComplete="organization" {...r("businessName")} />
      </Field>
      <Field label="Category" htmlFor="bp-category" required>
        <Select id="bp-category" {...r("category")}>
          {BUSINESS_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {BUSINESS_CATEGORY_LABELS[c]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="What you offer" htmlFor="bp-description" required className="sm:col-span-2" error={fieldError(errors, "description")} hint="Members see this on your profile. Be specific about who you help and how.">
        <Textarea id="bp-description" rows={4} maxLength={1500} {...r("description")} />
      </Field>
      <Field label="City" htmlFor="bp-city" required error={fieldError(errors, "city")}>
        <Input id="bp-city" maxLength={80} autoComplete="address-level2" {...r("city")} />
      </Field>
      <Field label="Areas you serve" htmlFor="bp-area" hint="Optional. For example: Kakkanad, Edappally, online" error={fieldError(errors, "serviceArea")}>
        <Input id="bp-area" maxLength={160} {...r("serviceArea")} />
      </Field>
      <Field label="Qualifications and registrations" htmlFor="bp-credentials" className="sm:col-span-2" hint="Shown publicly. Changing this on a verified profile sends it back for review." error={fieldError(errors, "credentials")}>
        <Input id="bp-credentials" maxLength={500} placeholder="e.g. BPT, MPT (Sports); IAP member" {...r("credentials")} />
      </Field>
      <Field label="Business phone" htmlFor="bp-phone" hint="Private: only the FITO team sees it." error={fieldError(errors, "phone")}>
        <Input id="bp-phone" type="tel" maxLength={20} autoComplete="tel" {...r("phone")} />
      </Field>
      <Field label="Business email" htmlFor="bp-email" hint="Private: only the FITO team sees it." error={fieldError(errors, "email")}>
        <Input id="bp-email" type="email" maxLength={160} autoComplete="email" {...r("email")} />
      </Field>
      <Field label="Website" htmlFor="bp-website" className="sm:col-span-2" hint="Optional. Shown on your profile." error={fieldError(errors, "website")}>
        <Input id="bp-website" type="url" maxLength={200} placeholder="https://" {...r("website")} />
      </Field>
      <div className="sm:col-span-2">
        <FormError message={formError} />
      </div>
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit" loading={submitting}>
          {mode === "create" ? "Create business profile" : "Save profile"}
        </Button>
      </div>
    </form>
  );
}
