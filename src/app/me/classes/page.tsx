import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { inGym } from "@/server/auth/context";
import { requireMemberContext } from "@/server/auth/page";
import { upcomingSessions } from "@/server/modules/classes/service";
import { ClassList } from "./class-list";

export const metadata: Metadata = { title: "Classes" };

export default async function MemberClassesPage() {
  const ctx = await requireMemberContext();
  const { today, sessions } = await inGym(ctx, (tx) => upcomingSessions(tx, ctx));
  return (
    <div className="space-y-4">
      <Link href="/me" className="inline-flex items-center gap-1.5 px-1 text-[13px] text-ink-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Home
      </Link>
      <div className="px-1">
        <div className="eyebrow mb-3">Group classes</div>
        <h1 className="font-display text-[32px] font-bold leading-[1.02] tracking-[-0.04em] sm:text-[38px]">Classes at {ctx.gym.name}</h1>
        <p className="mt-1 text-sm text-ink-muted">Book a place up to 7 days ahead. Cancel before the class starts if you can&apos;t make it.</p>
      </div>
      <ClassList
        today={today}
        sessions={sessions.map((s) => ({
          id: s.id,
          name: s.name,
          description: s.description,
          trainerName: s.trainerName,
          location: s.location,
          date: s.date,
          startTime: s.startTime,
          durationMinutes: s.durationMinutes,
          capacity: s.capacity,
          spotsLeft: s.spotsLeft,
          started: s.started,
          myBookingId: s.myBookingId,
          cancelled: s.cancelled,
        }))}
      />
    </div>
  );
}
