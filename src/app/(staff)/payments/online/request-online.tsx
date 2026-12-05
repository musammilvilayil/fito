"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/form";
import { api, errorMessage } from "@/lib/api";

export function RequestOnline({ requested }: { requested: boolean }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  if (requested) return <p className="text-sm text-ink-muted">Nothing else to do here for now.</p>;
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await api("/gym/payouts", { body: { contactNote: note } });
          toast.success("Request sent to FITO");
          router.refresh();
        } catch (err) {
          toast.error(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field label="When and how should we contact you? (optional)" htmlFor="payout-note">
        <Textarea id="payout-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={2} placeholder="For example: call after 6 pm" />
      </Field>
      <Button type="submit" loading={busy}>
        Request online payments
      </Button>
    </form>
  );
}
