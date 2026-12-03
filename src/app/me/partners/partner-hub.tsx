"use client";

import { CalendarClock, Dumbbell, Flag, HeartHandshake, MoreHorizontal, ShieldBan, Sparkles, Trophy, UserMinus, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ScopePicker, scopeSummary } from "@/components/partners/scope-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormError, Select, Textarea } from "@/components/ui/form";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { Avatar } from "@/components/ui/page";
import { EmptyState } from "@/components/ui/states";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, formatTime } from "@/shared/dates";
import { CHEER_EMOJI, CHEERS, REPORT_REASON_LABELS, type PartnerScope } from "@/shared/schemas/partners";

export type LinkView = {
  id: string;
  kind: "permanent" | "temporary";
  status: string;
  incoming: boolean;
  partner: { memberId: string; name: string; headline: string | null };
  iShare: PartnerScope[];
  theyShare: PartnerScope[];
  window: { startsAt: string; endsAt: string } | null;
  session: { title: string; note: string | null } | null;
  message: string | null;
  createdAt: string;
};
type FeedItem = { kind: string; at: string; partner: string; linkId: string; title: string; ref: string; completed?: number; total?: number };
type Status = { linkId: string; partner: string; atGymNow: boolean | null; visitStreak: number | null; workoutsThisWeek: number | null; mineThisWeek: number | null };
type Cheer = { id: string; from: string; emoji: (typeof CHEERS)[number]; message: string | null; at: string };

const FEED_ICON = { workout: Dumbbell, milestone: Trophy, progress: Sparkles, attendance: CalendarClock } as Record<string, typeof Dumbbell>;

export function PartnerHub({
  partners,
  sessions,
  liveSessionIds,
  incoming,
  outgoing,
  feed,
  statuses,
  cheers,
}: {
  partners: LinkView[];
  sessions: LinkView[];
  liveSessionIds: string[];
  incoming: LinkView[];
  outgoing: LinkView[];
  feed: FeedItem[];
  statuses: Status[];
  cheers: Cheer[];
}) {
  const router = useRouter();
  const [answering, setAnswering] = useState<LinkView | null>(null);
  const [sharing, setSharing] = useState<LinkView | null>(null);
  const [reporting, setReporting] = useState<LinkView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const statusOf = new Map(statuses.map((s) => [s.linkId, s]));

  async function act(key: string, fn: () => Promise<unknown>, done: string) {
    setBusy(key);
    try {
      await fn();
      toast.success(done);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }
  const end = (l: LinkView, done: string) => act(`end:${l.id}`, () => api(`/me/partners/${l.id}/end`, { method: "POST" }), done);
  const cheer = (linkId: string, emoji: (typeof CHEERS)[number], ref?: string) =>
    act(`cheer:${linkId}:${ref ?? ""}`, () => api(`/me/partners/${linkId}/cheer`, { body: { emoji, ref } }), `Sent ${CHEER_EMOJI[emoji]}`);
  const block = (l: LinkView) => act(`block:${l.id}`, () => api("/me/partners/blocks", { body: { memberId: l.partner.memberId, block: true } }), `${l.partner.name} is blocked`);

  const nothing = partners.length + sessions.length + incoming.length + outgoing.length === 0;

  return (
    <div className="space-y-5">
      {incoming.length > 0 && (
        <Card>
          <CardHeader title="Invites for you" />
          <ul className="divide-y divide-line">
            {incoming.map((l) => (
              <li key={l.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Avatar name={l.partner.name} size={38} />
                  <div className="min-w-0 text-sm">
                    <div className="font-medium">
                      {l.partner.name} · {l.kind === "temporary" ? (l.session?.title ?? "Workout together") : "Workout partner"}
                    </div>
                    {l.window && (
                      <div className="text-[12.5px] text-ink-muted">
                        {formatDateTime(l.window.startsAt)} – {formatTime(l.window.endsAt)}
                      </div>
                    )}
                    {l.message && <div className="text-[12.5px] text-ink-muted">“{l.message}”</div>}
                    <div className="text-[12px] text-ink-subtle">They&apos;d share: {scopeSummary(l.theyShare)}</div>
                  </div>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" variant="ghost" loading={busy === `end:${l.id}`} onClick={() => void end(l, "Invite declined")}>
                    Decline
                  </Button>
                  <Button size="sm" onClick={() => setAnswering(l)}>
                    Accept
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {nothing ? (
        <Card>
          <EmptyState
            icon={HeartHandshake}
            title="No workout partners yet"
            description="Find members at your gym who want a training buddy, or invite a friend with their member code."
            action={
              <Button asChild>
                <Link href="/me/partners/find">Find partners</Link>
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          {sessions.length > 0 && (
            <Card>
              <CardHeader title="Sessions" description="Temporary partners end on their own when the session is over." />
              <ul className="divide-y divide-line">
                {sessions.map((l) => {
                  const live = liveSessionIds.includes(l.id);
                  return (
                    <li key={l.id} className="flex items-center gap-3 px-5 py-3.5 text-sm">
                      <CalendarClock className="size-5 shrink-0 text-ink-subtle" aria-hidden />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 font-medium">
                          {l.session?.title ?? "Workout together"} with {l.partner.name}
                          {live && <Badge tone="lime">Live</Badge>}
                        </div>
                        <div className="text-[12.5px] text-ink-muted">
                          {l.window ? `${formatDateTime(l.window.startsAt)} – ${formatTime(l.window.endsAt)}` : ""} · you share {scopeSummary(l.iShare).toLowerCase()}
                        </div>
                      </div>
                      <Button size="sm" variant="ghost" loading={busy === `end:${l.id}`} onClick={() => void end(l, "Session ended")}>
                        End
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}

          {partners.length > 0 && (
            <Card>
              <CardHeader title="Your partners" />
              <ul className="divide-y divide-line">
                {partners.map((l) => {
                  const st = statusOf.get(l.id);
                  return (
                    <li key={l.id} className="px-5 py-4">
                      <div className="flex items-start gap-3">
                        <div className="relative">
                          <Avatar name={l.partner.name} size={40} />
                          {st?.atGymNow && <span className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-surface bg-success" title="At the gym now" />}
                        </div>
                        <div className="min-w-0 flex-1 text-sm">
                          <div className="font-medium">{l.partner.name}</div>
                          {l.partner.headline && <div className="text-[12.5px] text-ink-muted">{l.partner.headline}</div>}
                          <div className="mt-1 text-[12px] text-ink-subtle">
                            You share: {scopeSummary(l.iShare)} · They share: {scopeSummary(l.theyShare)}
                          </div>
                          {st && (st.atGymNow !== null || st.visitStreak) && (
                            <div className="mt-1 text-[12.5px] text-ink-muted">
                              {st.atGymNow ? "At the gym now" : st.atGymNow === false ? "Not at the gym" : ""}
                              {st.visitStreak ? ` · ${st.visitStreak}-day streak` : ""}
                            </div>
                          )}
                          {st?.workoutsThisWeek !== null && st?.workoutsThisWeek !== undefined && (
                            <div className="mt-2 flex items-center gap-2 rounded-xl bg-raised px-3 py-2 text-[12.5px]">
                              <Trophy className="size-4 text-lime" aria-hidden />
                              This week: you {st.mineThisWeek} · {l.partner.name} {st.workoutsThisWeek}
                              {st.mineThisWeek! > st.workoutsThisWeek ? " — you're ahead" : st.mineThisWeek! < st.workoutsThisWeek ? " — catch up!" : " — level"}
                            </div>
                          )}
                        </div>
                        <Menu
                          trigger={
                            <Button size="icon" variant="ghost" aria-label={`Options for ${l.partner.name}`}>
                              <MoreHorizontal />
                            </Button>
                          }
                        >
                          {CHEERS.map((e) => (
                            <MenuItem key={e} onSelect={() => void cheer(l.id, e)}>
                              <span aria-hidden>{CHEER_EMOJI[e]}</span> Send cheer
                            </MenuItem>
                          ))}
                          <MenuSeparator />
                          <MenuItem onSelect={() => setSharing(l)}>
                            <Users /> What I share
                          </MenuItem>
                          <MenuItem onSelect={() => void end(l, `${l.partner.name} removed`)}>
                            <UserMinus /> Remove partner
                          </MenuItem>
                          <MenuItem onSelect={() => void block(l)} danger>
                            <ShieldBan /> Block
                          </MenuItem>
                          <MenuItem onSelect={() => setReporting(l)} danger>
                            <Flag /> Report
                          </MenuItem>
                        </Menu>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}

          <Card>
            <CardHeader title="Activity" description="Only what your partners chose to share. Sessions show activity from the session itself." />
            {feed.length === 0 ? (
              <CardBody className="pt-0 text-sm text-ink-muted">Nothing shared with you yet.</CardBody>
            ) : (
              <ul className="divide-y divide-line">
                {feed.map((f) => {
                  const Icon = FEED_ICON[f.kind] ?? Sparkles;
                  return (
                    <li key={`${f.linkId}:${f.ref}`} className="flex items-center gap-3 px-5 py-3 text-sm">
                      <Icon className="size-[18px] shrink-0 text-lime" aria-hidden />
                      <div className="min-w-0 flex-1">
                        <div>
                          <span className="font-medium">{f.partner}</span> {f.kind === "workout" ? `did ${f.title}` : f.title.charAt(0).toLowerCase() + f.title.slice(1)}
                          {f.kind === "workout" && f.total ? ` · ${f.completed}/${f.total} exercises` : ""}
                        </div>
                        <div className="text-[12px] text-ink-subtle">{formatDateTime(f.at)}</div>
                      </div>
                      <Button size="sm" variant="ghost" aria-label={`Cheer ${f.partner}`} loading={busy === `cheer:${f.linkId}:${f.ref}`} onClick={() => void cheer(f.linkId, "fire", f.ref)}>
                        {CHEER_EMOJI.fire}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {cheers.length > 0 && (
            <Card>
              <CardHeader title="Cheers for you" />
              <ul className="divide-y divide-line">
                {cheers.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                    <span className="text-lg" aria-hidden>
                      {CHEER_EMOJI[c.emoji]}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{c.from}</span>
                      {c.message ? `: ${c.message}` : " cheered you on"}
                    </span>
                    <span className="text-[12px] text-ink-subtle">{formatDateTime(c.at)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {outgoing.length > 0 && (
            <Card>
              <CardHeader title="Invites you sent" />
              <ul className="divide-y divide-line">
                {outgoing.map((l) => (
                  <li key={l.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{l.partner.name}</span> · {l.kind === "temporary" ? (l.session?.title ?? "Session") : "Partner"} · waiting
                    </span>
                    <Button size="sm" variant="ghost" loading={busy === `end:${l.id}`} onClick={() => void end(l, "Invite withdrawn")}>
                      Withdraw
                    </Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}

      {answering && <ShareDialog key={`a${answering.id}`} link={answering} mode="accept" onClose={() => setAnswering(null)} />}
      {sharing && <ShareDialog key={`s${sharing.id}`} link={sharing} mode="edit" onClose={() => setSharing(null)} />}
      {reporting && <ReportDialog key={reporting.id} link={reporting} onClose={() => setReporting(null)} />}
    </div>
  );
}

function ShareDialog({ link, mode, onClose }: { link: LinkView; mode: "accept" | "edit"; onClose: () => void }) {
  const router = useRouter();
  const [shares, setShares] = useState<PartnerScope[]>(mode === "edit" ? link.iShare : []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setSaving(true);
    setError(null);
    try {
      if (mode === "accept") await api(`/me/partners/${link.id}/respond`, { body: { accept: true, shares } });
      else await api(`/me/partners/${link.id}/shares`, { body: { shares } });
      toast.success(mode === "accept" ? `You and ${link.partner.name} are partners` : "Sharing updated");
      onClose();
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={mode === "accept" ? `Partner with ${link.partner.name}` : `What you share with ${link.partner.name}`}
      description={mode === "accept" ? "Choose what they can see. Nothing is shared unless you tick it." : "Changes apply straight away."}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={saving} onClick={() => void save()}>
            {mode === "accept" ? "Accept" : "Save"}
          </Button>
        </>
      }
    >
      <ScopePicker value={shares} onChange={setShares} idPrefix={`share-${link.id}`} />
      <div className="mt-3">
        <FormError message={error} />
      </div>
    </Dialog>
  );
}

function ReportDialog({ link, onClose }: { link: LinkView; onClose: () => void }) {
  const router = useRouter();
  const [reason, setReason] = useState<keyof typeof REPORT_REASON_LABELS>("harassment");
  const [details, setDetails] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function send() {
    setSaving(true);
    try {
      await api("/me/partners/report", { body: { memberId: link.partner.memberId, reason, details, block: true } });
      toast.success("Report sent to your gym's managers");
      onClose();
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Report ${link.partner.name}`}
      description="Your gym's managers review reports. We also block them, so they can't see or contact you here."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" loading={saving} onClick={() => void send()}>
            Report and block
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Reason" htmlFor="report-reason">
          <Select id="report-reason" value={reason} onChange={(e) => setReason(e.target.value as keyof typeof REPORT_REASON_LABELS)}>
            {Object.entries(REPORT_REASON_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="What happened (optional)" htmlFor="report-details">
          <Textarea id="report-details" rows={3} maxLength={500} value={details} onChange={(e) => setDetails(e.target.value)} />
        </Field>
        <FormError message={error} />
      </div>
    </Dialog>
  );
}
