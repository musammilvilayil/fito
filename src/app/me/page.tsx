import { Boxes, CalendarDays, Dumbbell, IndianRupee, Salad, ScanLine, Scale } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowChip } from "@/components/ui/button";
import { CrowdCard } from "@/components/member/crowd-card";
import { WeekBars, type DayBar } from "@/components/member/week-widgets";
import { StandingBadge } from "@/components/members/standing-badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { cn } from "@/lib/cn";
import { addDays, diffDays, formatDate, formatTime } from "@/shared/dates";
import { BATCH_LABELS, batchHoursLabel } from "@/shared/batches";
import { CAN_CHECK_IN } from "@/shared/membership";
import { formatINR } from "@/shared/money";
import { GOAL_LABELS, LEVEL_LABELS, WEEKDAYS, type ExperienceLevel, type FitnessGoal } from "@/shared/schemas/workout";
import { estimateDayMinutes } from "@/shared/workout-rules";
import { isForToday, suggestDay, weekdayIndex } from "@/shared/workout-schedule";
import { inGym } from "@/server/auth/context";
import { requireMemberContext } from "@/server/auth/page";
import { gymCrowd } from "@/server/modules/attendance/crowd";
import { sequential } from "@/server/db/scope";
import { gymToday } from "@/server/modules/members/service";
import { memberHome } from "@/server/modules/portal/service";
import { onlineEnabled } from "@/server/modules/payments/online";
import { CheckInQr } from "./check-in-qr";
import { Updates } from "./updates";
import { AnnouncementList } from "@/components/announcements/announcement-list";
import { listAnnouncements } from "@/server/modules/announcements/service";

export const metadata: Metadata = { title: "Home" };

const DAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

export default async function MemberHomePage() {
  const ctx = await requireMemberContext();
  const [home, crowd, announcements, payOnline] = await inGym(ctx, (tx) =>
    sequential(
      () => memberHome(tx, ctx),
      () => gymCrowd(tx, ctx),
      () => listAnnouncements(tx, ctx),
      () => onlineEnabled(tx, ctx.gym.id),
    ),
  );
  const today = gymToday(ctx);
  const { member, attendance, plan, logs } = home;
  const current = member.current;
  const daysLeft = current ? diffDays(today, current.validUntil) : null;
  const day = plan ? suggestDay(plan.content.days, today, logs.logs, plan.id) : null;
  const doneToday = day && logs.logs.some((l) => l.planId === plan?.id && l.dayKey === day.key && l.performedOn === today);
  const firstName = member.fullName.split(" ")[0];
  const canCheckIn = CAN_CHECK_IN.has(member.standing);

  // This week, Monday to Sunday.
  const weekStart = addDays(today, -weekdayIndex(today));
  const week: DayBar[] = DAY_LETTERS.map((label, i) => {
    const date = addDays(weekStart, i);
    const v = attendance.visits.find((x) => x.date === date);
    const known = v?.checkOutAt ? Math.round((new Date(v.checkOutAt).getTime() - new Date(v.checkInAt).getTime()) / 60_000) : null;
    return { label, date, minutes: v ? (known ?? 60) : 0, estimated: Boolean(v && known === null), isToday: date === today };
  });
  const workoutsThisWeek = logs.logs.filter((l) => l.performedOn >= weekStart && l.completedExercises > 0).length;
  const goal = member.fitness.trainingDaysPerWeek ?? plan?.content.days.length ?? 3;
  const visitsThisWeek = week.filter((d) => d.minutes > 0).length;
  const minutesThisWeek = week.reduce((s, d) => s + d.minutes, 0);
  const heroImage = day && plan ? day.exercises.map((e) => plan.exercises[e.exerciseId]?.images[0]).find(Boolean) : undefined;

  const actions = [
    { href: "/me/scan", label: "Scan in", icon: ScanLine },
    { href: "/me/classes", label: "Classes", icon: CalendarDays },
    { href: "/me/nutrition", label: "Log food", icon: Salad },
    { href: "/me/progress?add=1", label: "Weigh in", icon: Scale },
    { href: "/me/equipment", label: "Equipment", icon: Boxes },
  ];
  const workoutLabel = doneToday
    ? "Done today"
    : day && day.weekday !== null && day.weekday !== undefined && !isForToday(day, today)
      ? `Next · ${WEEKDAYS[day.weekday]}`
      : "Today's workout";

  return (
    <div className="space-y-5">
      <div className="px-1">
        <p className="eyebrow">{formatDate(today)}</p>
        <h1 className="mt-3 text-[38px] font-bold leading-[0.95] tracking-[-0.04em]">Hi, {firstName}</h1>
      </div>

      {/* The next useful action: today's workout. */}
      {plan && day ? (
        <section aria-label={workoutLabel} className="surface relative overflow-hidden rounded-[var(--radius-card)] border">
          {heroImage && (
            // eslint-disable-next-line @next/next/no-img-element -- public-domain exercise photo
            <img src={heroImage} alt="" className="h-36 w-full bg-white object-cover sm:h-44" />
          )}
          <div className="p-5">
            <div className="text-[11.5px] font-semibold uppercase tracking-[0.18em] text-lime">{workoutLabel}</div>
            <h2 className="mt-1.5 text-[26px] font-bold leading-[1.02] tracking-[-0.03em]">{day.title}</h2>
            <p className="tabular mt-1 text-[13px] text-ink-muted">
              {estimateDayMinutes(day)} min · {day.exercises.length} exercises
              {member.fitness.experienceLevel ? ` · ${LEVEL_LABELS[member.fitness.experienceLevel as ExperienceLevel] ?? ""}` : ""}
            </p>
            <Link
              href={`/me/workouts?day=${encodeURIComponent(day.key)}`}
              className="group/btn mt-5 inline-flex h-12 items-center gap-2 rounded-full bg-lime pl-5 pr-1.5 text-[15px] font-semibold text-lime-ink transition-colors hover:bg-lime-hover"
            >
              <Dumbbell className="size-4" /> {doneToday ? "Review workout" : "Start workout"}
              <ArrowChip className="mr-0 size-9" />
            </Link>
          </div>
        </section>
      ) : (
        <Card>
          <EmptyState icon={Dumbbell} title="No workout plan yet" description="Your trainer will share a plan here once it's ready." />
        </Card>
      )}

      {/* At a glance: one strip, three numbers. */}
      <section aria-label="This week" className="surface grid grid-cols-3 divide-x divide-line rounded-[var(--radius-card)] border">
        <Stat label="Workouts" value={`${workoutsThisWeek}/${goal}`} hint="this week" />
        <Stat label="Visits" value={String(visitsThisWeek)} hint={minutesThisWeek ? `${Math.floor(minutesThisWeek / 60)}h ${minutesThisWeek % 60}m in gym` : "this week"} />
        <Stat label="Streak" value={String(attendance.streak)} hint={attendance.streak === 1 ? "day" : "days"} />
      </section>

      <nav aria-label="Shortcuts" className="grid grid-cols-5 gap-1">
        {actions.map((a) => (
          <Link key={a.label} href={a.href} className="group flex flex-col items-center gap-1.5 rounded-2xl py-2 text-center">
            <span className="grid size-12 place-items-center rounded-full border border-line bg-surface text-ink transition-colors group-hover:border-lime group-hover:text-lime">
              <a.icon className="size-5" />
            </span>
            <span className="text-[12px] font-medium text-ink-muted group-hover:text-ink">{a.label}</span>
          </Link>
        ))}
      </nav>

      <CrowdCard initial={crowd} timezone={ctx.gym.timezone} batch={member.batch === "any" ? null : `${BATCH_LABELS[member.batch]} · ${batchHoursLabel(member.batch, crowd.batches)}`} />

      {announcements.length > 0 && (
        <Card>
          <CardHeader title="From your gym" />
          <div className="border-t border-line">
            <AnnouncementList
              compact
              canManage={false}
              items={announcements.slice(0, 3).map((a) => ({ id: a.id, title: a.title, body: a.body, audience: a.audience, pinned: a.pinned, createdByName: a.createdByName, createdAt: a.createdAt.toISOString(), expiresAt: a.expiresAt?.toISOString() ?? null }))}
            />
          </div>
        </Card>
      )}

      <Card>
        <CardBody className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[12.5px] text-ink-subtle">Membership</div>
              <div className="truncate text-[17px] font-semibold">{current?.planName ?? "No active membership"}</div>
            </div>
            <StandingBadge standing={member.standing} />
          </div>
          {current ? (
            <>
              <p className="text-sm text-ink-muted">
                Valid until <span className="font-medium text-ink">{formatDate(current.validUntil)}</span>
                {daysLeft !== null && daysLeft >= 0 && <span className="tabular"> · {daysLeft === 0 ? "last day today" : `${daysLeft} day${daysLeft === 1 ? "" : "s"} left`}</span>}
              </p>
              {daysLeft !== null && daysLeft >= 0 && (
                <div className="h-1.5 overflow-hidden rounded-full bg-sunken" aria-hidden>
                  <div
                    className={cn("h-full rounded-full", daysLeft <= 7 ? "bg-warning" : "bg-lime")}
                    style={{ width: `${Math.min(100, Math.max(4, (daysLeft / Math.max(1, diffDays(current.startDate, current.validUntil))) * 100))}%` }}
                  />
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-ink-muted">{payOnline ? "Renew online or at the front desk." : "Visit the front desk to join or renew."}</p>
          )}
          {home.outstandingPaise > 0 && (
            <p className="flex items-center gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-[13px]">
              <IndianRupee className="size-4 shrink-0 text-warning" />
              <span className="flex-1">
                <span className="tabular font-semibold">{formatINR(home.outstandingPaise)}</span> due.{payOnline ? "" : " Please pay at the front desk."}
              </span>
              {payOnline && (
                <Link href="/me/pay" className="shrink-0 rounded-full bg-lime px-3 py-1 text-[12.5px] font-semibold text-lime-ink hover:bg-lime-hover">
                  Pay online
                </Link>
              )}
            </p>
          )}
          {payOnline && home.outstandingPaise <= 0 && (
            <Link href="/me/pay" className="inline-flex text-[13px] font-semibold text-lime hover:underline">
              Renew online
            </Link>
          )}
        </CardBody>
      </Card>

      <CheckInQr memberId={member.id} memberCode={member.memberCode} memberName={member.fullName} canCheckIn={canCheckIn} />

      <Card>
        <CardBody>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-[15px] font-semibold">Weekly activity</h2>
            <span className="text-[12px] text-ink-subtle">minutes at the gym</span>
          </div>
          <WeekBars days={week} />
        </CardBody>
      </Card>

      <Updates
        items={home.notifications.items.map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link, read: Boolean(n.readAt), at: n.createdAt.toISOString() }))}
        unread={home.notifications.unread}
        timezone={ctx.gym.timezone}
      />

      <Card>
        <CardHeader title="Recent visits" description={`${attendance.thisMonth} this month${plan?.goal ? ` · goal: ${GOAL_LABELS[plan.goal as FitnessGoal] ?? plan.goal}` : ""}`} />
        {attendance.visits.length === 0 ? (
          <CardBody className="text-sm text-ink-muted">No visits yet. Show your QR code at the front desk when you arrive.</CardBody>
        ) : (
          <ul className="divide-y divide-line">
            {attendance.visits.slice(0, 5).map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                <span>{v.date === today ? "Today" : formatDate(v.date)}</span>
                <span className="tabular text-ink-muted">
                  {formatTime(v.checkInAt, ctx.gym.timezone)}
                  {v.checkOutAt ? ` – ${formatTime(v.checkOutAt, ctx.gym.timezone)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="min-w-0 px-3 py-4 text-center">
      <div className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-ink-subtle">{label}</div>
      <div className="tabular mt-2 font-display text-[28px] font-bold leading-none tracking-[-0.03em]">{value}</div>
      <div className="mt-1 truncate text-[11.5px] text-ink-subtle">{hint}</div>
    </div>
  );
}
