"use client";

import { BadgeCheck, Building2, Check, Link2, QrCode, Smartphone, Unlink, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError, Input } from "@/components/ui/form";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDate, formatDateTime } from "@/shared/dates";
import { formatINR } from "@/shared/money";
import { bankForVpa, VPA_PATTERN } from "@/shared/upi";

type Direct = {
  mode: "razorpay" | "upi" | "route" | "off";
  method: "razorpay" | "upi" | null;
  oauthAvailable: boolean;
  routeActive: boolean;
  razorpay: { accountId: string; mode: "test" | "live"; connectedAt: string } | null;
  upi: { vpa: string; payeeName: string; verifiedName: string | null; bank: string | null } | null;
};

/** The owner picks how members pay: the gym's own Razorpay, or its UPI ID. */
export function DirectPaySettings({ direct, canManage }: { direct: Direct; canManage: boolean }) {
  const router = useRouter();
  const search = useSearchParams();
  const [busy, setBusy] = useState<string | null>(null);
  const [upiOpen, setUpiOpen] = useState(false);

  useEffect(() => {
    const r = search.get("razorpay");
    if (!r) return;
    if (r === "connected") toast.success("Razorpay connected. Members now pay straight into your Razorpay account.");
    else if (r === "cancelled") toast.message("Razorpay wasn't connected.");
    else toast.error(search.get("message") ?? "Razorpay couldn't be connected. Try again.");
    router.replace("/payments/online");
  }, [search, router]);

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    try {
      await fn();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const connect = () =>
    run("connect", async () => {
      const r = await api<{ url: string }>("/payments/direct/razorpay", { method: "POST" });
      window.location.assign(r.url);
    });
  const disconnect = () =>
    run("disconnect", async () => {
      await api("/payments/direct/razorpay", { method: "DELETE" });
      toast.success("Razorpay disconnected");
      router.refresh();
    });
  const use = (method: "razorpay" | "upi" | "route") =>
    run(`use:${method}`, async () => {
      await api("/payments/direct", { method: "PATCH", body: { method } });
      toast.success("Saved. Members see the change straight away.");
      router.refresh();
    });

  const live = direct.mode;
  return (
    <Card>
      <CardHeader
        title="How members pay you"
        description="Money goes straight to your own account. FITO never holds it and takes no fee on these payments."
      />
      <div className="grid gap-px border-t border-line bg-line md:grid-cols-2">
        <Option
          icon={Building2}
          title="Your Razorpay account"
          active={live === "razorpay"}
          lines={[
            "UPI, cards and net banking. Payments confirm by themselves.",
            "Razorpay pays into your bank on your account's settlement schedule. Razorpay's own fee applies.",
          ]}
        >
          {direct.razorpay ? (
            <div className="space-y-3">
              <p className="flex flex-wrap items-center gap-2 text-[13px] text-ink-muted">
                <BadgeCheck className="size-4 text-success" /> Connected {formatDate(direct.razorpay.connectedAt.slice(0, 10))}
                <span className="tabular text-ink-subtle">{direct.razorpay.accountId}</span>
                {direct.razorpay.mode === "test" && <Badge tone="warning">Test mode</Badge>}
              </p>
              {canManage && (
                <div className="flex flex-wrap gap-2">
                  {live !== "razorpay" && (
                    <Button size="sm" onClick={() => void use("razorpay")} loading={busy === "use:razorpay"} disabled={busy !== null}>
                      <Check /> Use this
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => void disconnect()} loading={busy === "disconnect"} disabled={busy !== null}>
                    <Unlink /> Disconnect
                  </Button>
                </div>
              )}
            </div>
          ) : !direct.oauthAvailable ? (
            <p className="text-[13px] text-ink-subtle">Coming soon: FITO is finishing Razorpay&apos;s partner approval.</p>
          ) : canManage ? (
            <div className="space-y-2">
              <Button size="sm" onClick={() => void connect()} loading={busy === "connect"} disabled={busy !== null}>
                <Link2 /> Connect Razorpay
              </Button>
              <p className="text-[12.5px] text-ink-subtle">You sign in on Razorpay&apos;s own page. No Razorpay account yet? You can create one there (PAN and bank account needed).</p>
            </div>
          ) : (
            <p className="text-[13px] text-ink-subtle">Ask the gym owner to connect it.</p>
          )}
        </Option>

        <Option
          icon={Smartphone}
          title="Your UPI ID"
          active={live === "upi"}
          lines={["Members pay your UPI ID from any UPI app. No fees at all.", "You confirm each payment after checking your bank app."]}
        >
          {direct.upi ? (
            <div className="space-y-3">
              <div className="text-[13px]">
                <div className="tabular font-medium text-ink">{direct.upi.vpa}</div>
                <div className="text-ink-muted">
                  {direct.upi.verifiedName ?? direct.upi.payeeName}
                  {direct.upi.bank ? ` · ${direct.upi.bank}` : ""}
                </div>
              </div>
              {canManage && (
                <div className="flex flex-wrap gap-2">
                  {live !== "upi" && (
                    <Button size="sm" onClick={() => void use("upi")} loading={busy === "use:upi"} disabled={busy !== null}>
                      <Check /> Use this
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setUpiOpen(true)} disabled={busy !== null}>
                    Change
                  </Button>
                </div>
              )}
            </div>
          ) : canManage ? (
            <Button size="sm" variant="secondary" onClick={() => setUpiOpen(true)}>
              <QrCode /> Add UPI ID
            </Button>
          ) : (
            <p className="text-[13px] text-ink-subtle">Ask the gym owner to add it.</p>
          )}
        </Option>
      </div>
      {direct.routeActive && canManage && live !== "route" && (
        <CardBody className="border-t border-line text-[13px] text-ink-muted">
          Payments through FITO (with the FITO fee and autopay) are also set up for you.{" "}
          <button className="font-medium text-ink underline" onClick={() => void use("route")} disabled={busy !== null}>
            Use those instead
          </button>
        </CardBody>
      )}
      {live === "off" && (
        <CardBody className="border-t border-line text-[13px] text-ink-muted">Members can&apos;t pay in the app yet. Pick one above and they can pay straight away.</CardBody>
      )}
      {upiOpen && <UpiDialog current={direct.upi} onClose={() => setUpiOpen(false)} />}
    </Card>
  );
}

function Option({
  icon: Icon,
  title,
  active,
  lines,
  children,
}: {
  icon: typeof Building2;
  title: string;
  active: boolean;
  lines: string[];
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-3 bg-surface p-5", active && "bg-lime-soft/40")}>
      <div className="flex items-center gap-2.5">
        <span className="grid size-9 place-items-center rounded-full border border-line bg-raised">
          <Icon className="size-4" />
        </span>
        <span className="font-semibold text-ink">{title}</span>
        {active && <Badge tone="lime">Members use this</Badge>}
      </div>
      <ul className="space-y-1 text-[13px] text-ink-muted">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <div className="mt-auto">{children}</div>
    </div>
  );
}

function UpiDialog({ current, onClose }: { current: Direct["upi"]; onClose: () => void }) {
  const router = useRouter();
  const [vpa, setVpa] = useState(current?.vpa ?? "");
  const [name, setName] = useState(current?.payeeName ?? "");
  const [checked, setChecked] = useState<{ vpa: string; bank: string | null; name: string | null; checked: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"check" | "save" | null>(null);
  const clean = vpa.trim().toLowerCase();
  const valid = VPA_PATTERN.test(clean);
  const bank = valid ? bankForVpa(clean) : null;

  async function check() {
    setBusy("check");
    setError(null);
    try {
      const r = await api<NonNullable<typeof checked>>(`/payments/direct/upi?vpa=${encodeURIComponent(clean)}`);
      setChecked(r);
      if (r.name && !name.trim()) setName(r.name);
    } catch (err) {
      setChecked(null);
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("save");
    setError(null);
    try {
      await api("/payments/direct/upi", { method: "PUT", body: { vpa: clean, payeeName: name } });
      toast.success("UPI ID saved. Members now pay it directly.");
      onClose();
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Your UPI ID"
      description="The UPI ID of the bank account the gym's money should go to. You'll find it in your UPI app's profile (Google Pay, PhonePe, Paytm or your bank's app)."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={busy === "save"} disabled={!valid || !name.trim() || busy !== null}>
            Save and use
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="UPI ID" htmlFor="upi-vpa" required hint={bank ? `Bank: ${bank}` : valid ? "We don't recognise this bank handle, but it can still work." : "Like gymname@okaxis or 98xxxxxx10@ybl"}>
          <div className="flex gap-2">
            <Input
              id="upi-vpa"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="gymname@okaxis"
              value={vpa}
              onChange={(e) => {
                setVpa(e.target.value);
                setChecked(null);
              }}
            />
            <Button variant="secondary" onClick={() => void check()} disabled={!valid || busy !== null} loading={busy === "check"}>
              Check
            </Button>
          </div>
        </Field>
        {checked && checked.vpa === clean && (
          <div className="flex items-start gap-2 rounded-xl border border-line bg-raised px-3 py-2.5 text-[13px]">
            {checked.checked ? <BadgeCheck className="mt-0.5 size-4 shrink-0 text-success" /> : <X className="mt-0.5 size-4 shrink-0 text-ink-subtle" />}
            <span>
              {checked.name ? (
                <>
                  Account holder: <span className="font-semibold">{checked.name}</span>. Make sure this is the gym&apos;s account.
                </>
              ) : checked.checked ? (
                "This UPI ID exists. The bank didn't share the holder's name."
              ) : (
                "We couldn't look this up automatically. Send ₹1 to it from another phone to be sure."
              )}
            </span>
          </div>
        )}
        <Field label="Name members see" htmlFor="upi-name" required hint="Shown in the member's UPI app when they pay.">
          <Input id="upi-name" maxLength={50} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Iron Temple Fitness" />
        </Field>
        <FormError message={error} />
      </div>
    </Dialog>
  );
}

type Claim = {
  id: string;
  memberId: string;
  memberName: string;
  memberCode: string;
  description: string;
  amountPaise: number;
  vpa: string;
  utr: string;
  status: "pending" | "confirmed" | "rejected";
  rejectReason: string | null;
  createdAt: string;
};

/** UPI payments members say they made: staff tick them off against the bank app. */
export function UpiClaims({ claims, canRecord, timezone }: { claims: Claim[]; canRecord: boolean; timezone: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<Claim | null>(null);
  const [reason, setReason] = useState("");
  const pending = claims.filter((c) => c.status === "pending");

  async function decide(c: Claim, body: { decision: "confirm" } | { decision: "reject"; reason: string }) {
    setBusy(c.id);
    try {
      const r = await api<{ status: string; receiptNumber?: string }>(`/payments/upi-claims/${c.id}`, { body });
      toast.success(r.status === "confirmed" ? `Confirmed. Receipt ${r.receiptNumber}.` : "Marked as not received. The member was told.");
      setRejecting(null);
      setReason("");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader
        title="UPI payments to check"
        description={pending.length ? `${pending.length} waiting. Find the UPI reference in your bank or UPI app, then confirm.` : "Nothing waiting. Members' UPI payments show here to confirm."}
      />
      {claims.length > 0 && (
        <ul className="divide-y divide-line border-t border-line">
          {claims.map((c) => (
            <li key={c.id} className={cn("flex flex-wrap items-center gap-3 px-5 py-3.5", c.status !== "pending" && "opacity-70")}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <a href={`/members/${c.memberId}`} className="font-medium hover:underline">
                    {c.memberName}
                  </a>
                  <span className="text-[12.5px] text-ink-subtle">{c.memberCode}</span>
                </div>
                <div className="text-[13px] text-ink-muted">
                  {c.description} · {formatDateTime(c.createdAt, timezone)}
                </div>
                <div className="tabular text-[13px]">
                  UPI ref <span className="font-semibold">{c.utr}</span>
                  {c.status === "rejected" && c.rejectReason ? <span className="text-danger"> · {c.rejectReason}</span> : null}
                </div>
              </div>
              <div className="tabular w-24 text-right font-semibold">{formatINR(c.amountPaise)}</div>
              {c.status === "pending" ? (
                canRecord ? (
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => void decide(c, { decision: "confirm" })} loading={busy === c.id} disabled={busy !== null}>
                      <Check /> Received
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setRejecting(c)} disabled={busy !== null}>
                      Not received
                    </Button>
                  </div>
                ) : (
                  <Badge tone="warning">Waiting</Badge>
                )
              ) : (
                <Badge tone={c.status === "confirmed" ? "success" : "danger"}>{c.status === "confirmed" ? "Confirmed" : "Not received"}</Badge>
              )}
            </li>
          ))}
        </ul>
      )}
      {rejecting && (
        <Dialog
          open
          onOpenChange={(o) => !o && setRejecting(null)}
          title="Payment not received?"
          description={`${rejecting.memberName} · ${formatINR(rejecting.amountPaise)} · UPI ref ${rejecting.utr}. The member is told so they can check with their bank.`}
          footer={
            <>
              <Button variant="ghost" onClick={() => setRejecting(null)}>
                Back
              </Button>
              <Button variant="danger" disabled={!reason.trim()} loading={busy === rejecting.id} onClick={() => void decide(rejecting, { decision: "reject", reason: reason.trim() })}>
                Mark not received
              </Button>
            </>
          }
        >
          <Field label="Reason" htmlFor="upi-reject" hint="The member sees this.">
            <Input id="upi-reject" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. No payment with this reference in our account" />
          </Field>
        </Dialog>
      )}
    </Card>
  );
}
