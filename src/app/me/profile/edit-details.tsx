"use client";

import { Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import { api } from "@/lib/api";
import { fieldError, useApiForm } from "@/lib/use-api-form";
import { GENDER_LABELS, GENDERS, memberSelfUpdateSchema } from "@/shared/schemas/member";

export type OwnDetails = {
  gender: string | null;
  dateOfBirth: string | null;
  address: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
};

/** "Edit" on the member's profile: personal details the member can change without the front desk. */
export function EditDetails({ details }: { details: OwnDetails }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <Pencil /> Edit
      </Button>
      {open && <DetailsDialog details={details} onClose={() => setOpen(false)} />}
    </>
  );
}

function DetailsDialog({ details, onClose }: { details: OwnDetails; onClose: () => void }) {
  const router = useRouter();
  const { form, formError, run, errors, submitting } = useApiForm(memberSelfUpdateSchema, {
    gender: (details.gender ?? "") as never,
    dateOfBirth: details.dateOfBirth ?? "",
    address: details.address ?? "",
    emergencyContactName: details.emergencyContactName ?? "",
    emergencyContactPhone: details.emergencyContactPhone ?? "",
  });
  const reg = form.register;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="Your details" description="Name, phone and email are changed at the front desk.">
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async (values) => {
            await api("/me/details", { method: "PATCH", body: values });
            toast.success("Details saved");
            onClose();
            router.refresh();
          });
        }}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Gender" htmlFor="d-gender" error={fieldError(errors, "gender")}>
            <Select id="d-gender" {...reg("gender")}>
              <option value="">Not set</option>
              {GENDERS.map((g) => (
                <option key={g} value={g}>
                  {GENDER_LABELS[g]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Date of birth" htmlFor="d-dob" error={fieldError(errors, "dateOfBirth")}>
            <Input id="d-dob" type="date" max={new Date().toISOString().slice(0, 10)} {...reg("dateOfBirth")} />
          </Field>
        </div>
        <Field label="Address" htmlFor="d-address" error={fieldError(errors, "address")}>
          <Textarea id="d-address" rows={2} {...reg("address")} />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Emergency contact name" htmlFor="d-ecn" error={fieldError(errors, "emergencyContactName")}>
            <Input id="d-ecn" {...reg("emergencyContactName")} />
          </Field>
          <Field label="Emergency contact phone" htmlFor="d-ecp" error={fieldError(errors, "emergencyContactPhone")}>
            <Input id="d-ecp" type="tel" inputMode="tel" placeholder="+91 98xxx xxxxx" {...reg("emergencyContactPhone")} />
          </Field>
        </div>
        <FormError message={formError} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={submitting}>
            Save details
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
