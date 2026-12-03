"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FormError, Textarea } from "@/components/ui/form";
import { api, ApiError, errorMessage } from "@/lib/api";

type Status = "draft" | "pending_review" | "verified" | "rejected" | "suspended";
type Action = "verify" | "reject" | "suspend" | "reinstate";

const ACTIONS: Record<Status, { action: Action; label: string; variant: "primary" | "secondary" | "danger" }[]> = {
  pending_review: [
    { action: "verify", label: "Verify", variant: "primary" },
    { action: "reject", label: "Send back for changes", variant: "secondary" },
  ],
  verified: [{ action: "suspend", label: "Suspend", variant: "danger" }],
  suspended: [{ action: "reinstate", label: "Reinstate", variant: "primary" }],
  draft: [],
  rejected: [],
};

const DONE: Record<Action, string> = { verify: "Verified. They're now visible in Discover.", reject: "Sent back with your note", suspend: "Suspended and hidden from members", reinstate: "Reinstated" };

export function DecisionPanel({ id, status }: { id: string; status: Status }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const actions = ACTIONS[status];

  async function decide(action: Action) {
    setBusy(action);
    setError(null);
    try {
      await api(`/platform/businesses/${id}/decision`, { body: { action, note } });
      toast.success(DONE[action]);
      setNote("");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError && err.fieldErrors.note ? err.fieldErrors.note : errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (actions.length === 0) {
    return <p className="text-sm text-ink-muted">{status === "draft" ? "The provider hasn't sent their details yet." : "Waiting for the provider to update and resend."}</p>;
  }
  return (
    <div className="space-y-3">
      <Field label="Note to the provider" htmlFor="decision-note" hint="Required when sending back or suspending. The provider sees it.">
        <Textarea id="decision-note" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        {actions.map((a) => (
          <Button key={a.action} variant={a.variant} loading={busy === a.action} disabled={busy !== null} onClick={() => void decide(a.action)}>
            {a.label}
          </Button>
        ))}
      </div>
    </div>
  );
}
