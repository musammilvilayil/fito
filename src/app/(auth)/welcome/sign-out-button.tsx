"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";

export function SignOutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="secondary"
      size="lg"
      className="w-full"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        const r = await api<{ remaining: number }>("/auth/logout", { method: "POST" }).catch(() => ({ remaining: 0 }));
        // Other people still signed in on this device pick their account (and PIN) themselves.
        router.replace(r.remaining > 0 ? "/accounts" : "/login");
        router.refresh();
      }}
    >
      Sign out
    </Button>
  );
}
