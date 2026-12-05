"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { api, errorMessage } from "@/lib/api";

export function PayoutAccountForm({ gymId, gymName, accountId, status }: { gymId: string; gymName: string; accountId: string | null; status: string }) {
  const router = useRouter();
  const [value, setValue] = useState(accountId ?? "");
  const [busy, setBusy] = useState(false);

  async function save(next: "active" | "paused") {
    setBusy(true);
    try {
      await api(`/platform/payouts/${gymId}`, { body: { razorpayAccountId: value, status: next } });
      toast.success(next === "active" ? `Online payments on for ${gymName}` : `Paused ${gymName}`);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void save("active");
      }}
    >
      <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder="acc_XXXXXXXXXXXXXX" aria-label={`Razorpay linked account for ${gymName}`} className="min-w-0 flex-1 font-mono" />
      <Button type="submit" size="sm" loading={busy}>
        {status === "active" ? "Update" : "Activate"}
      </Button>
      {status === "active" && (
        <Button type="button" size="sm" variant="ghost" onClick={() => void save("paused")} disabled={busy}>
          Pause
        </Button>
      )}
    </form>
  );
}
