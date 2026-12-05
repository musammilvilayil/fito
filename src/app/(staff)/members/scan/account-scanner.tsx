"use client";

import { Camera, CameraOff, CheckCircle2, Link2, Loader2, UserPlus } from "lucide-react";
import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/form";
import { Avatar } from "@/components/ui/page";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useQrCamera } from "@/lib/use-qr-camera";
import { formatPhone } from "@/shared/phone";

type Lookup = {
  person: { fullName: string; phone: string | null; email: string | null };
  alreadyMemberId: string | null;
  matches: { id: string; fullName: string; memberCode: string; phone: string | null; email: string | null }[];
};

/**
 * Staff scan the QR a person shows from their FITO account ("Add me to a
 * gym"), see who it is, then link it to their existing register entry or add
 * them as a new member. A handheld scanner or the typed code works too.
 */
export function AccountScanner({ canLinkExisting }: { canLinkExisting: boolean }) {
  const busyRef = useRef(false);
  const [code, setCode] = useState("");
  const [typed, setTyped] = useState("");
  const [found, setFound] = useState<Lookup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ memberId: string; name: string; created: boolean } | null>(null);

  const look = useCallback(async (text: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const data = await api<Lookup>("/members/link-account/lookup", { body: { code: text } });
      setCode(text);
      setFound(data);
    } catch (err) {
      setFound(null);
      setError(errorMessage(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  const onDecoded = useCallback(
    (text: string, stop: () => void) => {
      if (!text.startsWith("FITO-ADD:")) return;
      stop();
      void look(text);
    },
    [look],
  );
  const { videoRef, canvasRef, camera, cameraError, startCamera, stopCamera } = useQrCamera(onDecoded, busyRef);

  async function link(memberId: string | null) {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ memberId: string; created: boolean }>("/members/link-account", { body: { code, memberId } });
      setDone({ memberId: r.memberId, name: found?.person.fullName ?? "Member", created: r.created });
      setFound(null);
      setCode("");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card className="overflow-hidden">
        <div className="relative aspect-[4/3] w-full bg-black sm:aspect-video">
          <video ref={videoRef} className={cn("h-full w-full object-cover", camera !== "on" && "hidden")} playsInline muted aria-label="Camera preview" />
          <canvas ref={canvasRef} className="hidden" />
          {camera === "on" && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center" aria-hidden>
              <div className="size-[58%] max-h-[70%] rounded-3xl border-2 border-lime/80 shadow-[0_0_0_9999px_rgb(0_0_0/0.35)]" style={{ aspectRatio: "1" }} />
            </div>
          )}
          {camera !== "on" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
              {camera === "error" ? <CameraOff className="size-9 text-white/60" /> : <Camera className="size-9 text-lime" />}
              <p className="max-w-sm text-sm text-white/75">{cameraError ?? "Point the camera at the QR on the member's phone."}</p>
              <Button onClick={() => void startCamera()} loading={camera === "starting"}>
                <Camera /> {camera === "error" ? "Try again" : "Start camera"}
              </Button>
            </div>
          )}
          {busy && (
            <div className="absolute right-3 top-3 rounded-full bg-black/60 p-2">
              <Loader2 className="size-4 animate-spin text-lime" />
            </div>
          )}
        </div>
        {camera === "on" && (
          <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-[12.5px] text-ink-muted">
            <span className="inline-flex items-center gap-2">
              <span className="size-2 animate-pulse rounded-full bg-lime" /> Scanning…
            </span>
            <Button variant="ghost" size="sm" onClick={stopCamera}>
              Stop camera
            </Button>
          </div>
        )}
        <form
          className="flex gap-2 border-t border-line p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim()) void look(typed.trim());
          }}
        >
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Or type / scan the code (FITO-ADD:…)" aria-label="Account code" className="flex-1" />
          <Button type="submit" variant="secondary" disabled={!typed.trim() || busy}>
            Look up
          </Button>
        </form>
      </Card>

      {error && (
        <p role="alert" className="rounded-[var(--radius-card)] border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
          {error}
        </p>
      )}

      {done && (
        <Card>
          <CardBody className="flex flex-wrap items-center gap-3">
            <CheckCircle2 className="size-6 text-success" />
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{done.created ? `${done.name} added` : `${done.name} linked`}</div>
              <p className="text-sm text-ink-muted">Their FITO app now shows your gym. Sell a membership next.</p>
            </div>
            <Button asChild>
              <Link href={`/members/${done.memberId}`}>Open member</Link>
            </Button>
          </CardBody>
        </Card>
      )}

      {found && (
        <Card>
          <CardHeader title="Is this the person in front of you?" description="Check their name and phone before adding them." />
          <CardBody className="space-y-5">
            <div className="flex items-center gap-3">
              <Avatar name={found.person.fullName} size={44} />
              <div className="min-w-0">
                <div className="truncate text-[16px] font-semibold">{found.person.fullName}</div>
                <div className="truncate text-sm text-ink-muted">
                  {[found.person.phone ? formatPhone(found.person.phone) : null, found.person.email].filter(Boolean).join(" · ") || "No contact details"}
                </div>
              </div>
            </div>

            {found.alreadyMemberId ? (
              <div className="flex flex-wrap items-center gap-3">
                <p className="flex-1 text-sm text-ink-muted">Already a member of your gym.</p>
                <Button asChild variant="secondary">
                  <Link href={`/members/${found.alreadyMemberId}`}>Open member</Link>
                </Button>
              </div>
            ) : (
              <>
                {found.matches.length > 0 && (
                  <div>
                    <div className="text-[11.5px] font-semibold uppercase tracking-[0.14em] text-ink-subtle">Already on your register</div>
                    <ul className="mt-2 divide-y divide-line border-y border-line">
                      {found.matches.map((m) => (
                        <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium">{m.fullName}</div>
                            <div className="truncate text-[13px] text-ink-muted">
                              {m.memberCode}
                              {m.phone ? ` · ${formatPhone(m.phone)}` : ""}
                            </div>
                          </div>
                          {canLinkExisting && (
                            <Button size="sm" onClick={() => void link(m.id)} disabled={busy}>
                              <Link2 /> Link to {m.memberCode}
                            </Button>
                          )}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-2 text-[12.5px] text-ink-subtle">Linking keeps their membership, payments and history with their account.</p>
                  </div>
                )}
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="ghost" onClick={() => setFound(null)}>
                    Cancel
                  </Button>
                  <Button variant={found.matches.length ? "secondary" : "primary"} onClick={() => void link(null)} disabled={busy}>
                    <UserPlus /> Add as new member
                  </Button>
                </div>
              </>
            )}
          </CardBody>
        </Card>
      )}
    </div>
  );
}
