"use client";

import { Laptop, Lock, LockOpen, Smartphone } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError, Input } from "@/components/ui/form";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/shared/dates";

type Device = { id: string; userAgent: string | null; ip: string | null; lastSeenAt: string; createdAt: string; current: boolean };

/** A short, readable device name from a user-agent string. */
function deviceName(ua: string | null) {
  if (!ua) return "Unknown device";
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone or iPad" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : null;
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : /FITO/i.test(ua) ? "FITO app" : null;
  return [browser, os].filter(Boolean).join(" on ") || "Unknown device";
}
const isPhone = (ua: string | null) => Boolean(ua && /Android|iPhone|Mobile/.test(ua));

export function DeviceSecurity({ locked, devices }: { locked: boolean; devices: Device[] }) {
  const router = useRouter();
  const [pinOpen, setPinOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [pin, setPin] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);

  function openPin(remove: boolean) {
    setRemoving(remove);
    setPin("");
    setPassword("");
    setErrors({});
    setError(null);
    setPinOpen(true);
  }

  async function savePin() {
    setSaving(true);
    setErrors({});
    setError(null);
    try {
      await api("/auth/switch-pin", { body: { pin: removing ? null : pin, currentPassword: password } });
      toast.success(removing ? "PIN removed" : "PIN set for this device");
      setPinOpen(false);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fieldErrors).length) setErrors(err.fieldErrors);
      else setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function revoke(which: { sessionId: string } | { others: true }) {
    setRevoking("sessionId" in which ? which.sessionId : "others");
    try {
      const r = await api<{ removed: number }>("/auth/sessions/revoke", { body: which });
      toast.success(r.removed === 1 ? "Signed out 1 device" : `Signed out ${r.removed} devices`);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRevoking(null);
    }
  }

  const others = devices.filter((d) => !d.current);

  return (
    <>
      <Card className="mb-6">
        <CardHeader
          title="Shared device PIN"
          description="On a phone or tablet several people use, ask for a PIN before anyone switches into your account here."
          action={<Badge tone={locked ? "success" : "neutral"}>{locked ? "On" : "Off"}</Badge>}
        />
        <CardBody className="flex flex-wrap gap-2 pt-0">
          <Button variant="secondary" onClick={() => openPin(false)}>
            <Lock /> {locked ? "Change PIN" : "Set a PIN"}
          </Button>
          {locked && (
            <Button variant="ghost" onClick={() => openPin(true)}>
              <LockOpen /> Remove PIN
            </Button>
          )}
        </CardBody>
      </Card>

      <Card className="mb-6">
        <CardHeader
          title="Where you're signed in"
          description="Sign out a device you don't recognise, then change your password."
          action={
            others.length > 0 ? (
              <Button size="sm" variant="ghost" loading={revoking === "others"} onClick={() => void revoke({ others: true })}>
                Sign out all others
              </Button>
            ) : undefined
          }
        />
        <ul className="divide-y divide-line">
          {devices.map((d) => {
            const Icon = isPhone(d.userAgent) ? Smartphone : Laptop;
            return (
              <li key={d.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                <Icon className="size-5 shrink-0 text-ink-subtle" aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 font-medium">
                    {deviceName(d.userAgent)} {d.current && <Badge tone="lime">This device</Badge>}
                  </div>
                  <div className="text-[12.5px] text-ink-subtle">
                    Last active {formatDateTime(d.lastSeenAt)} · signed in {formatDateTime(d.createdAt)}
                  </div>
                </div>
                {!d.current && (
                  <Button size="sm" variant="ghost" loading={revoking === d.id} onClick={() => void revoke({ sessionId: d.id })}>
                    Sign out
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      <Dialog
        open={pinOpen}
        onOpenChange={setPinOpen}
        title={removing ? "Remove the PIN" : locked ? "Change your PIN" : "Set a PIN for this device"}
        description={removing ? "Anyone using this device will be able to switch into your account." : "4 to 6 digits. You'll enter it when switching back to your account on this device."}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setPinOpen(false)}>
              Cancel
            </Button>
            <Button loading={saving} disabled={!password || (!removing && !/^\d{4,6}$/.test(pin))} onClick={() => void savePin()}>
              {removing ? "Remove PIN" : "Save PIN"}
            </Button>
          </>
        }
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void savePin();
          }}
        >
          {!removing && (
            <Field label="PIN" htmlFor="new-pin" error={errors.pin}>
              <Input id="new-pin" inputMode="numeric" autoComplete="off" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} className="tabular tracking-[0.3em]" />
            </Field>
          )}
          <Field label="Your password" htmlFor="pin-password" error={errors.currentPassword}>
            <Input id="pin-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <FormError message={error} />
        </form>
      </Dialog>
    </>
  );
}
