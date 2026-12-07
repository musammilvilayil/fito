"use client";

import { CalendarDays, Clock, MapPin, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { timeLabel } from "@/shared/class-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";
import { addDays, formatDate } from "@/shared/dates";

type Session = {
  id: string;
  name: string;
  description: string | null;
  trainerName: string | null;
  location: string | null;
  date: string;
  startTime: string;
  durationMinutes: number;
  capacity: number;
  spotsLeft: number;
  started: boolean;
  myBookingId: string | null;
  cancelled: { reason: string | null } | null;
};

function dayLabel(date: string, today: string) {
  if (date === today) return "Today";
  if (date === addDays(today, 1)) return "Tomorrow";
  const wd = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", timeZone: "UTC" });
  return `${wd}, ${formatDate(date)}`;
}

export function ClassList({ today, sessions }: { today: string; sessions: Session[] }) {
  if (sessions.length === 0) {
    return (
      <Card>
        <EmptyState icon={CalendarDays} title="No classes this week" description="Your gym hasn't put any group classes on the timetable yet." />
      </Card>
    );
  }
  const days = [...new Set(sessions.map((s) => s.date))];
  const mine = sessions.filter((s) => s.myBookingId && !s.cancelled && !s.started).length;
  return (
    <div className="space-y-5">
      {mine > 0 && <p className="px-1 text-[13px] text-lime">You&apos;re booked into {mine === 1 ? "1 class" : `${mine} classes`} this week.</p>}
      {days.map((d) => (
        <section key={d}>
          <h2 className="mb-2 px-1 text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-subtle">{dayLabel(d, today)}</h2>
          <Card>
            <ul className="divide-y divide-line">
              {sessions
                .filter((s) => s.date === d)
                .map((s) => (
                  <SessionRow key={`${s.id}-${s.date}`} s={s} />
                ))}
            </ul>
          </Card>
        </section>
      ))}
    </div>
  );
}

function SessionRow({ s }: { s: Session }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const booked = Boolean(s.myBookingId);

  async function act() {
    setBusy(true);
    try {
      if (booked) {
        await api(`/classes/bookings/${s.myBookingId}`, { method: "DELETE" });
        toast.success("Booking cancelled");
      } else {
        await api("/classes/bookings", { body: { classId: s.id, date: s.date } });
        toast.success(`Booked: ${s.name}, ${timeLabel(s.startTime)}`);
      }
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  let status: React.ReactNode = null;
  if (s.cancelled) status = <Badge tone="danger">Cancelled</Badge>;
  else if (s.started) status = <Badge>{booked ? "You booked" : "Started"}</Badge>;
  else if (booked)
    status = (
      <Button size="sm" variant="ghost" loading={busy} onClick={act}>
        Cancel booking
      </Button>
    );
  else if (s.spotsLeft === 0) status = <Badge tone="warning">Full</Badge>;
  else
    status = (
      <Button size="sm" loading={busy} onClick={act}>
        Book
      </Button>
    );

  return (
    <li className={cn("flex items-start gap-3 px-4 py-3.5", (s.cancelled || s.started) && "opacity-60")}>
      <div className="w-16 shrink-0 pt-0.5">
        <div className="tabular text-[14px] font-semibold text-ink">{timeLabel(s.startTime)}</div>
        <div className="flex items-center gap-1 text-[12px] text-ink-muted">
          <Clock className="size-3" /> {s.durationMinutes}m
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className={cn("text-[15px] font-semibold text-ink", s.cancelled && "line-through")}>{s.name}</span>
          {booked && !s.cancelled && <Badge tone="lime">Booked</Badge>}
        </div>
        <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12.5px] text-ink-muted">
          {s.trainerName && (
            <span className="inline-flex items-center gap-1">
              <UserRound className="size-3" /> {s.trainerName}
            </span>
          )}
          {s.location && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3" /> {s.location}
            </span>
          )}
          {!s.cancelled && !s.started && <span>{s.spotsLeft === 0 ? "No places left" : `${s.spotsLeft} of ${s.capacity} places left`}</span>}
        </div>
        {s.cancelled?.reason && <p className="mt-1 text-[12.5px] text-danger">{s.cancelled.reason}</p>}
        {s.description && !s.cancelled && <p className="mt-1 text-[12.5px] text-ink-subtle">{s.description}</p>}
      </div>
      <div className="shrink-0">{status}</div>
    </li>
  );
}
