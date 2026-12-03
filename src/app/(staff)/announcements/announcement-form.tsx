"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import { api } from "@/lib/api";
import { fieldError, useApiForm } from "@/lib/use-api-form";
import { ANNOUNCEMENT_AUDIENCES, AUDIENCE_LABELS, announcementSchema } from "@/shared/schemas/announcement";

export function AnnouncementForm({ today }: { today: string }) {
  const router = useRouter();
  const { form, formError, run, errors, submitting } = useApiForm(announcementSchema, {
    title: "",
    body: "",
    audience: "everyone",
    pinned: false,
    showUntil: "",
    notify: true,
  });
  const r = form.register;
  const submit = () =>
    run(async (values) => {
      await api("/announcements", { body: values });
      toast.success(values.notify ? "Posted and sent" : "Posted");
      form.reset();
      router.refresh();
    });
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Field label="Title" htmlFor="ann-title" required error={fieldError(errors, "title")}>
        <Input id="ann-title" maxLength={100} placeholder="e.g. Closed on Onam" {...r("title")} />
      </Field>
      <Field label="Message" htmlFor="ann-body" required error={fieldError(errors, "body")}>
        <Textarea id="ann-body" rows={4} maxLength={1000} {...r("body")} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Who sees it" htmlFor="ann-audience">
          <Select id="ann-audience" {...r("audience")}>
            {ANNOUNCEMENT_AUDIENCES.map((a) => (
              <option key={a} value={a}>
                {AUDIENCE_LABELS[a]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Show until" htmlFor="ann-until" hint="Empty: until removed" error={fieldError(errors, "showUntil")}>
          <Input id="ann-until" type="date" min={today} {...r("showUntil")} />
        </Field>
      </div>
      <div className="space-y-2">
        <Checkbox label="Pin to the top" {...r("pinned")} />
        <Checkbox label="Also send as a notification" {...r("notify")} />
      </div>
      <FormError message={formError} />
      <Button type="submit" loading={submitting} className="w-full">
        Post announcement
      </Button>
    </form>
  );
}
