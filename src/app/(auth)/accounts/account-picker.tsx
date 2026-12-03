"use client";

import { Check, Lock, LogOut, Plus, UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError, Input } from "@/components/ui/form";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";

type Account = { sessionId: string; fullName: string; contact: string | null; locked: boolean; current: boolean };
const MAX = 5;

export function AccountPicker({ accounts }: { accounts: Account[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [pinFor, setPinFor] = useState<Account | null>(null);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);

  async function open(a: Account, withPin?: string) {
    if (a.current) {
      router.replace("/go");
      return;
    }
    if (a.locked && !withPin) {
      setPin("");
      setPinError(null);
      setPinFor(a);
      return;
    }
    setBusy(a.sessionId);
    try {
      await api("/auth/accounts/switch", { body: { sessionId: a.sessionId, pin: withPin } });
      toast.success(`Switched to ${a.fullName}`);
      router.replace("/go");
      router.refresh();
    } catch (err) {
      if (pinFor) setPinError(errorMessage(err));
      else toast.error(errorMessage(err));
      setBusy(null);
      router.refresh();
    }
  }

  async function remove(a: Account) {
    setBusy(a.sessionId);
    try {
      const r = await api<{ signedIn: boolean }>("/auth/accounts/remove", { body: { sessionId: a.sessionId } });
      toast.success(`${a.fullName} signed out on this device`);
      if (!r.signedIn && accounts.length <= 1) router.replace("/login");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (accounts.length === 0) {
    return (
      <div className="space-y-4 text-center">
        <p className="text-sm text-ink-muted">No one is signed in on this device.</p>
        <Button asChild size="lg" className="w-full">
          <Link href="/login">Sign in</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
        {accounts.map((a) => (
          <li key={a.sessionId} className="flex items-center gap-1 pr-2">
            <button
              type="button"
              onClick={() => void open(a)}
              disabled={busy !== null}
              className={cn("flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-raised disabled:opacity-60", a.current && "bg-lime-soft/60")}
              aria-label={a.current ? `Continue as ${a.fullName}` : `Switch to ${a.fullName}${a.locked ? " (PIN needed)" : ""}`}
            >
              <Avatar name={a.fullName} size={40} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 truncate font-medium">
                  {a.fullName}
                  {a.locked && <Lock className="size-3.5 text-ink-subtle" aria-hidden />}
                </span>
                <span className="block text-[12.5px] text-ink-subtle">{a.current ? "Using now" : (a.contact ?? "Signed in")}</span>
              </span>
              {a.current && <Check className="size-4 text-lime" aria-hidden />}
            </button>
            <Button size="icon" variant="ghost" aria-label={`Sign out ${a.fullName} on this device`} disabled={busy !== null} onClick={() => void remove(a)}>
              <LogOut />
            </Button>
          </li>
        ))}
      </ul>
      {accounts.length < MAX ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Button asChild variant="secondary">
            <Link href="/login?add=1">
              <Plus /> Add account
            </Link>
          </Button>
          <Button asChild variant="ghost">
            <Link href="/signup?add=1">
              <UserPlus /> New member account
            </Link>
          </Button>
        </div>
      ) : (
        <p className="text-center text-[12.5px] text-ink-subtle">This device holds up to {MAX} accounts. Sign one out to add another.</p>
      )}

      <Dialog
        open={pinFor !== null}
        onOpenChange={(o) => !o && setPinFor(null)}
        title={pinFor ? `Enter ${pinFor.fullName}'s PIN` : "PIN"}
        description="This account asks for a PIN before switching to it on this device."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPinFor(null)}>
              Cancel
            </Button>
            <Button loading={busy !== null} disabled={!/^\d{4,6}$/.test(pin)} onClick={() => pinFor && void open(pinFor, pin)}>
              Switch
            </Button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (pinFor && /^\d{4,6}$/.test(pin)) void open(pinFor, pin);
          }}
          className="space-y-3"
        >
          <Field label="PIN" htmlFor="switch-pin">
            <Input
              id="switch-pin"
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              className="tabular text-center text-lg tracking-[0.4em]"
              autoFocus
            />
          </Field>
          <FormError message={pinError} />
        </form>
      </Dialog>
    </div>
  );
}
