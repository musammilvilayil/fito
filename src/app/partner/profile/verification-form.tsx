"use client";

import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, FormError, Input } from "@/components/ui/form";
import { api, ApiError, errorMessage } from "@/lib/api";

type Doc = { label: string; reference: string };

export function VerificationForm({ initial, hasActiveService }: { initial: Doc[]; hasActiveService: boolean }) {
  const router = useRouter();
  const [docs, setDocs] = useState<Doc[]>(initial.length ? initial : [{ label: "", reference: "" }]);
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const set = (i: number, patch: Partial<Doc>) => setDocs((d) => d.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function submit() {
    setSaving(true);
    setError(null);
    setFieldErrors({});
    try {
      await api("/business/verification", { body: { documents: docs, confirm } });
      toast.success("Sent for verification");
      router.push("/partner");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) setFieldErrors(err.fieldErrors);
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  if (!hasActiveService) {
    return (
      <p className="text-sm text-ink-muted">
        Add at least one active service first.{" "}
        <Link href="/partner/services" className="font-medium text-lime hover:underline">
          Go to services
        </Link>
      </p>
    );
  }

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {docs.map((d, i) => (
        <div key={i} className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] sm:items-end">
          <Field label="Registration or licence" htmlFor={`doc-label-${i}`} error={fieldErrors[`documents.${i}.label`]}>
            <Input id={`doc-label-${i}`} maxLength={80} placeholder="e.g. Kerala State Council registration" value={d.label} onChange={(e) => set(i, { label: e.target.value })} />
          </Field>
          <Field label="Number or verification link" htmlFor={`doc-ref-${i}`} error={fieldErrors[`documents.${i}.reference`]}>
            <Input id={`doc-ref-${i}`} maxLength={200} value={d.reference} onChange={(e) => set(i, { reference: e.target.value })} />
          </Field>
          <Button type="button" variant="ghost" size="icon" aria-label="Remove" disabled={docs.length === 1} onClick={() => setDocs((x) => x.filter((_, j) => j !== i))}>
            <Trash2 />
          </Button>
        </div>
      ))}
      {docs.length < 5 && (
        <Button type="button" variant="ghost" size="sm" onClick={() => setDocs((d) => [...d, { label: "", reference: "" }])}>
          <Plus /> Add another
        </Button>
      )}
      <Checkbox checked={confirm} onChange={(e) => setConfirm(e.target.checked)} label="These details are accurate and belong to me or my business." />
      <FormError message={error} />
      <div className="flex justify-end">
        <Button type="submit" loading={saving} disabled={!confirm}>
          Send for verification
        </Button>
      </div>
    </form>
  );
}
