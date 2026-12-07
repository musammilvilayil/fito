"use client";

import { CalendarDays, CalendarX2, Clock, MapPin, MoreHorizontal, Pencil, Plus, Trash2, UserRound, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import { Menu, MenuItem } from "@/components/ui/menu";
import { EmptyState } from "@/components/ui/states";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fieldError, useApiForm } from "@/lib/use-api-form";
import { formatDate } from "@/shared/dates";
import { timeLabel } from "@/shared/class-time";
import { gymClassSchema, gymClassUpdateSchema, WEEKDAY_NAMES } from "@/shared/schemas/classes";

type ClassItem = {
  id: string;
  name: string;
  description: string | null;
  trainerStaffId: string | null;
  trainerName: string | null;
  weekday: number;
  startTime: string;
  durationMinutes: number;
  capacity: number;
  location: string | null;
};
type Session = ClassItem & { date: string; started: boolean; booked: number; spotsLeft: number; cancelled: { reason: string | null } | null };
type Trainer = { id: string; fullName: string };

export function ClassesBoard({
  canManage,
  timetable,
  sessions,
  today,
  trainers,
}: {
  canManage: boolean;
  timetable: ClassItem[];
  sessions: Session[];
  today: string;
  trainers: Trainer[];
}) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ClassItem | null>(null);
  const [roster, setRoster] = useState<Session | null>(null);
  const [cancelling, setCancelling] = useState<Session | null>(null);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="Weekly timetable"
          description={timetable.length ? `${timetable.length} classes a week` : undefined}
          action={
            canManage && (
              <Button size="sm" onClick={() => setAdding(true)}>
                <Plus /> Add class
              </Button>
            )
          }
        />
        {timetable.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title="No classes yet"
            description={canManage ? "Add yoga, zumba, HIIT or any group class. Members can then book a place from the app." : "Your manager hasn't added any classes yet."}
          />
        ) : (
          <div className="grid grid-cols-1 gap-px overflow-hidden border-t border-line bg-line sm:grid-cols-2 lg:grid-cols-7">
            {WEEKDAY_NAMES.map((day, wd) => {
              const items = timetable.filter((c) => c.weekday === wd);
              return (
                <div key={day} className="min-h-24 bg-surface p-3">
                  <div className="mb-2 text-[11.5px] font-semibold uppercase tracking-[0.1em] text-ink-subtle">{day}</div>
                  {items.length === 0 ? (
                    <p className="text-[12.5px] text-ink-subtle">—</p>
                  ) : (
                    <ul className="space-y-2">
                      {items.map((c) => (
                        <li key={c.id} className="group relative rounded-xl border border-line bg-raised/60 p-2.5">
                          <div className="tabular text-[12px] text-ink-muted">{timeLabel(c.startTime, c.durationMinutes)}</div>
                          <div className="mt-0.5 pr-6 text-[13.5px] font-semibold leading-snug text-ink">{c.name}</div>
                          <div className="mt-0.5 text-[12px] text-ink-muted">
                            {c.trainerName ?? "No trainer"} · {c.capacity} places
                          </div>
                          {canManage && (
                            <div className="absolute right-1.5 top-1.5">
                              <Menu
                                trigger={
                                  <button aria-label={`Options for ${c.name}`} className="grid size-7 place-items-center rounded-full text-ink-muted hover:bg-hover hover:text-ink">
                                    <MoreHorizontal className="size-4" />
                                  </button>
                                }
                              >
                                <MenuItem onSelect={() => setEditing(c)}>
                                  <Pencil /> Edit
                                </MenuItem>
                                <RemoveItem item={c} />
                              </Menu>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {sessions.length > 0 && (
        <Card>
          <CardHeader title="Next 7 days" description="Tap a class to see who's coming." />
          <ul className="divide-y divide-line">
            {sessions.map((s) => (
              <li key={`${s.id}-${s.date}`} className={cn("flex flex-wrap items-center gap-3 px-5 py-3", s.cancelled && "opacity-60")}>
                <div className="w-24 shrink-0 text-[13px]">
                  <div className="font-medium text-ink">{s.date === today ? "Today" : formatDate(s.date)}</div>
                  <div className="tabular text-ink-muted">{timeLabel(s.startTime)}</div>
                </div>
                <button type="button" onClick={() => setRoster(s)} className="min-w-0 flex-1 text-left">
                  <div className={cn("text-sm font-medium text-ink hover:underline", s.cancelled && "line-through")}>{s.name}</div>
                  <div className="text-[12.5px] text-ink-muted">
                    {s.trainerName ?? "No trainer"}
                    {s.location ? ` · ${s.location}` : ""}
                  </div>
                </button>
                {s.cancelled ? (
                  <Badge tone="danger">Cancelled</Badge>
                ) : (
                  <Badge tone={s.spotsLeft === 0 ? "warning" : "neutral"}>
                    <Users className="size-3" /> {s.booked}/{s.capacity}
                  </Badge>
                )}
                {canManage && !s.cancelled && !s.started && (
                  <Button variant="ghost" size="sm" onClick={() => setCancelling(s)}>
                    <CalendarX2 /> Cancel date
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {adding && <ClassDialog trainers={trainers} onClose={() => setAdding(false)} />}
      {editing && <ClassDialog trainers={trainers} item={editing} onClose={() => setEditing(null)} />}
      {roster && <RosterDialog session={roster} onClose={() => setRoster(null)} />}
      {cancelling && <CancelDateDialog session={cancelling} onClose={() => setCancelling(null)} />}
    </div>
  );
}

function RemoveItem({ item }: { item: ClassItem }) {
  const router = useRouter();
  return (
    <MenuItem
      danger
      onSelect={async () => {
        try {
          const r = await api<{ cancelledBookings: number }>(`/classes/${item.id}`, { method: "DELETE" });
          toast.success(r.cancelledBookings ? `Removed. ${r.cancelledBookings} booking(s) cancelled and members told.` : "Class removed");
          router.refresh();
        } catch (err) {
          toast.error(errorMessage(err));
        }
      }}
    >
      <Trash2 /> Remove from timetable
    </MenuItem>
  );
}

function ClassDialog({ trainers, item, onClose }: { trainers: Trainer[]; item?: ClassItem; onClose: () => void }) {
  const router = useRouter();
  const editing = Boolean(item);
  const schema = editing ? gymClassUpdateSchema : gymClassSchema;
  const { form, formError, run, errors, submitting } = useApiForm(schema as typeof gymClassSchema, {
    name: item?.name ?? "",
    description: item?.description ?? "",
    trainerStaffId: item?.trainerStaffId ?? "",
    weekdays: item ? [String(item.weekday)] : [],
    weekday: item?.weekday ?? 0,
    startTime: item?.startTime ?? "07:00",
    durationMinutes: item?.durationMinutes ?? 60,
    capacity: item?.capacity ?? 20,
    location: item?.location ?? "",
  } as never);
  const r = form.register;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={editing ? "Edit class" : "Add a class"} size="lg">
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async (values) => {
            if (item) await api(`/classes/${item.id}`, { method: "PATCH", body: values });
            else await api("/classes", { body: values });
            toast.success(editing ? "Class updated" : "Class added");
            onClose();
            router.refresh();
          });
        }}
      >
        <Field label="Class name" htmlFor="c-name" required error={fieldError(errors, "name")}>
          <Input id="c-name" maxLength={60} placeholder="e.g. Morning yoga" {...r("name")} />
        </Field>
        {editing ? (
          <Field label="Day" htmlFor="c-day">
            <Select id="c-day" {...r("weekday" as never)}>
              {WEEKDAY_NAMES.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <fieldset>
            <legend className="mb-2 text-[13px] font-medium text-ink-muted">
              Days<span className="ml-0.5 text-lime">*</span>
            </legend>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
              {WEEKDAY_NAMES.map((d, i) => (
                <Checkbox key={d} value={String(i)} label={d.slice(0, 3)} {...r("weekdays")} />
              ))}
            </div>
            {fieldError(errors, "weekdays") && <p className="mt-1.5 text-[12px] text-danger">{fieldError(errors, "weekdays")}</p>}
          </fieldset>
        )}
        <div className="grid grid-cols-3 gap-3">
          <Field label="Starts" htmlFor="c-start" error={fieldError(errors, "startTime")}>
            <Input id="c-start" type="time" {...r("startTime")} />
          </Field>
          <Field label="Minutes" htmlFor="c-min" error={fieldError(errors, "durationMinutes")}>
            <Input id="c-min" type="number" min={15} max={240} step={5} {...r("durationMinutes")} />
          </Field>
          <Field label="Places" htmlFor="c-cap" error={fieldError(errors, "capacity")}>
            <Input id="c-cap" type="number" min={1} max={500} {...r("capacity")} />
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Trainer" htmlFor="c-trainer" error={fieldError(errors, "trainerStaffId")}>
            <Select id="c-trainer" {...r("trainerStaffId")}>
              <option value="">No trainer</option>
              {trainers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.fullName}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Where" htmlFor="c-loc" hint="Optional" error={fieldError(errors, "location")}>
            <Input id="c-loc" maxLength={60} placeholder="e.g. Studio 1" {...r("location")} />
          </Field>
        </div>
        <Field label="Description" htmlFor="c-desc" hint="Optional. Members see it when booking." error={fieldError(errors, "description")}>
          <Textarea id="c-desc" rows={2} maxLength={300} {...r("description")} />
        </Field>
        <FormError message={formError} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={submitting}>
            {editing ? "Save class" : "Add class"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

type Roster = { name: string; capacity: number; people: { bookingId: string; fullName: string; memberCode: string; phone: string | null }[] };

function RosterDialog({ session, onClose }: { session: Session; onClose: () => void }) {
  const [data, setData] = useState<Roster | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Roster>(`/classes/${session.id}/roster?date=${session.date}`)
      .then(setData)
      .catch((e) => setError(errorMessage(e)));
  }, [session.id, session.date]);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={session.name}
      description={`${formatDate(session.date)} · ${timeLabel(session.startTime, session.durationMinutes)}${session.location ? ` · ${session.location}` : ""}`}
    >
      <div className="mb-3 flex flex-wrap gap-3 text-[13px] text-ink-muted">
        <span className="inline-flex items-center gap-1.5">
          <UserRound className="size-3.5" /> {session.trainerName ?? "No trainer"}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Clock className="size-3.5" /> {session.durationMinutes} min
        </span>
        {session.location && (
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="size-3.5" /> {session.location}
          </span>
        )}
      </div>
      {error ? (
        <p className="text-sm text-danger">{error}</p>
      ) : !data ? (
        <p className="text-sm text-ink-muted">Loading…</p>
      ) : data.people.length === 0 ? (
        <p className="text-sm text-ink-muted">Nobody has booked yet.</p>
      ) : (
        <>
          <p className="mb-2 text-[13px] text-ink-muted">
            {data.people.length} of {data.capacity} places booked
          </p>
          <ol className="divide-y divide-line rounded-xl border border-line">
            {data.people.map((p, i) => (
              <li key={p.bookingId} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="tabular w-5 text-ink-subtle">{i + 1}</span>
                <span className="flex-1 font-medium">{p.fullName}</span>
                <span className="text-[12.5px] text-ink-muted">{p.phone ?? p.memberCode}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </Dialog>
  );
}

function CancelDateDialog({ session, onClose }: { session: Session; onClose: () => void }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Cancel ${session.name}?`}
      description={`Only ${formatDate(session.date)}. The weekly class stays on the timetable.${session.booked ? ` ${session.booked} member(s) booked will be told.` : ""}`}
    >
      <Field label="Reason" htmlFor="cd-reason" hint="Optional. Members see it.">
        <Input id="cd-reason" maxLength={200} placeholder="e.g. Trainer on leave" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <FormError message={error} />
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Keep it
        </Button>
        <Button
          variant="danger"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await api(`/classes/${session.id}/cancel-date`, { body: { date: session.date, reason } });
              toast.success("Class cancelled for that day");
              onClose();
              router.refresh();
            } catch (err) {
              setError(errorMessage(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          Cancel this date
        </Button>
      </div>
    </Dialog>
  );
}
