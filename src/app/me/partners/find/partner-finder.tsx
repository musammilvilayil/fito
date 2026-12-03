"use client";

import { Loader2, Search, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ScopePicker } from "@/components/partners/scope-picker";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, FormError, Input, Textarea } from "@/components/ui/form";
import { Avatar } from "@/components/ui/page";
import { api, ApiError, errorMessage } from "@/lib/api";
import { BATCH_LABELS } from "@/shared/batches";
import { TEMP_SESSION_MAX_HOURS, type PartnerScope } from "@/shared/schemas/partners";

type Found = { memberId: string; name: string; headline: string | null; batch: keyof typeof BATCH_LABELS };
type Target = { memberId?: string; memberCode?: string; name: string };

export function PartnerFinder({ prefs, blocked }: { prefs: { discoverable: boolean; headline: string | null }; blocked: { memberId: string; name: string }[] }) {
  const router = useRouter();
  const [discoverable, setDiscoverable] = useState(prefs.discoverable);
  const [headline, setHeadline] = useState(prefs.headline ?? "");
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [inviting, setInviting] = useState<Target | null>(null);
  const [unblocking, setUnblocking] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      api<{ members: Found[] }>(`/me/partners/discover?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
        .then((d) => {
          setFound(d.members);
          setLoadError(null);
        })
        .catch((err) => {
          if ((err as Error).name !== "AbortError") setLoadError(errorMessage(err));
        });
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  async function savePrefs() {
    setSavingPrefs(true);
    try {
      await api("/me/partners/prefs", { body: { discoverable, headline } });
      toast.success(discoverable ? "Members can now find you" : "You're hidden from partner search");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSavingPrefs(false);
    }
  }

  async function unblock(b: { memberId: string; name: string }) {
    setUnblocking(b.memberId);
    try {
      await api("/me/partners/blocks", { body: { memberId: b.memberId, block: false } });
      toast.success(`${b.name} unblocked`);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUnblocking(null);
    }
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Be findable" description="Off by default. When on, members of your gym see your first name, initial and this line, nothing else." />
        <CardBody className="space-y-3 pt-0">
          <Checkbox checked={discoverable} onChange={(e) => setDiscoverable(e.target.checked)} label="Let members of my gym find me as a workout partner" />
          <Field label="About you (optional)" htmlFor="partner-headline" hint="For example: mornings, strength, beginner friendly">
            <Input id="partner-headline" maxLength={80} value={headline} onChange={(e) => setHeadline(e.target.value)} />
          </Field>
          <div className="flex justify-end">
            <Button variant="secondary" loading={savingPrefs} onClick={() => void savePrefs()}>
              Save
            </Button>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Members open to partnering" />
        <CardBody className="space-y-3 pt-0">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" aria-hidden />
            <Input aria-label="Search members" className="pl-9" placeholder="Name or interest" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {loadError ? (
            <FormError message={loadError} />
          ) : found === null ? (
            <div className="grid place-items-center py-6" role="status" aria-label="Loading">
              <Loader2 className="size-5 animate-spin text-lime" />
            </div>
          ) : found.length === 0 ? (
            <p className="py-4 text-center text-sm text-ink-muted">{q ? "No one matches that." : "No one at your gym is open to partnering yet. Invite a friend with their member code below."}</p>
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
              {found.map((m) => (
                <li key={m.memberId} className="flex items-center gap-3 px-4 py-3">
                  <Avatar name={m.name} size={38} />
                  <div className="min-w-0 flex-1 text-sm">
                    <div className="font-medium">{m.name}</div>
                    <div className="truncate text-[12.5px] text-ink-muted">{[m.headline, m.batch !== "any" ? BATCH_LABELS[m.batch] : null].filter(Boolean).join(" · ") || "Open to partnering"}</div>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => setInviting({ memberId: m.memberId, name: m.name })}>
                    <UserPlus /> Invite
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Invite a friend by member code" description="Their code is on their profile in the FITO app (for example M0042)." />
        <CardBody className="flex gap-2 pt-0">
          <Input aria-label="Member code" placeholder="M0042" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={20} />
          <Button disabled={!code.trim()} onClick={() => setInviting({ memberCode: code.trim(), name: code.trim() })}>
            Invite
          </Button>
        </CardBody>
      </Card>

      {blocked.length > 0 && (
        <Card>
          <CardHeader title="Blocked" description="Blocked members can't find, invite or see you." />
          <ul className="divide-y divide-line">
            {blocked.map((b) => (
              <li key={b.memberId} className="flex items-center gap-3 px-5 py-3 text-sm">
                <span className="flex-1">{b.name}</span>
                <Button size="sm" variant="ghost" loading={unblocking === b.memberId} onClick={() => void unblock(b)}>
                  Unblock
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {inviting && <InviteDialog key={inviting.memberId ?? inviting.memberCode} target={inviting} onClose={() => setInviting(null)} />}
    </div>
  );
}

/** Local "YYYY-MM-DDTHH:mm" for datetime-local inputs. */
function localInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function InviteDialog({ target, onClose }: { target: Target; onClose: () => void }) {
  const router = useRouter();
  const [kind, setKind] = useState<"permanent" | "temporary">("permanent");
  const [shares, setShares] = useState<PartnerScope[]>(["workouts"]);
  const [message, setMessage] = useState("");
  const [title, setTitle] = useState("Workout together");
  // Next quarter hour, for 90 minutes (computed once, when the dialog opens).
  const [startsAt, setStartsAt] = useState(() => localInput(new Date(Math.ceil(Date.now() / 900_000) * 900_000)));
  const [endsAt, setEndsAt] = useState(() => localInput(new Date(Math.ceil(Date.now() / 900_000) * 900_000 + 90 * 60_000)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function send() {
    setSaving(true);
    setError(null);
    setFieldErrors({});
    try {
      await api("/me/partners", {
        body: {
          memberId: target.memberId,
          memberCode: target.memberCode,
          kind,
          shares,
          message,
          ...(kind === "temporary" ? { title, startsAt: new Date(startsAt).toISOString(), endsAt: new Date(endsAt).toISOString() } : {}),
        },
      });
      toast.success("Invite sent");
      onClose();
      router.push("/me/partners");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) setFieldErrors(err.fieldErrors);
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Invite ${target.name}`}
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={saving} onClick={() => void send()}>
            Send invite
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Invite type">
          {(
            [
              ["permanent", "Workout partner", "Until either of you ends it"],
              ["temporary", "One session", `A single workout, up to ${TEMP_SESSION_MAX_HOURS} hours`],
            ] as const
          ).map(([k, label, hint]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={`rounded-2xl border px-3 py-2.5 text-left text-sm transition-colors ${kind === k ? "border-lime bg-lime-soft" : "border-line hover:bg-raised"}`}
            >
              <span className="block font-medium">{label}</span>
              <span className="block text-[12px] text-ink-muted">{hint}</span>
            </button>
          ))}
        </div>
        {kind === "temporary" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="What" htmlFor="inv-title" className="sm:col-span-2">
              <Input id="inv-title" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field label="Starts" htmlFor="inv-start" error={fieldErrors.startsAt}>
              <Input id="inv-start" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
            </Field>
            <Field label="Ends" htmlFor="inv-end" error={fieldErrors.endsAt}>
              <Input id="inv-end" type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
            </Field>
          </div>
        )}
        <ScopePicker value={shares} onChange={setShares} idPrefix="invite" />
        <Field label="Message (optional)" htmlFor="inv-msg">
          <Textarea id="inv-msg" rows={2} maxLength={200} value={message} onChange={(e) => setMessage(e.target.value)} />
        </Field>
        <FormError message={error && !fieldErrors.startsAt && !fieldErrors.endsAt ? error : null} />
      </div>
    </Dialog>
  );
}
