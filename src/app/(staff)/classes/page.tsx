import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page";
import { hasPermission, inGym } from "@/server/auth/context";
import { requireStaffContext } from "@/server/auth/page";
import { sequential } from "@/server/db/scope";
import { listTimetable, upcomingSessions } from "@/server/modules/classes/service";
import { listTrainers } from "@/server/modules/staff/service";
import { ClassesBoard } from "./classes-board";

export const metadata: Metadata = { title: "Classes" };

export default async function ClassesPage() {
  const ctx = await requireStaffContext();
  const canManage = hasPermission(ctx, "classes.manage");
  const [timetable, upcoming, trainers] = await inGym(ctx, (tx) =>
    sequential(
      () => listTimetable(tx),
      () => upcomingSessions(tx, ctx),
      () => listTrainers(tx, ctx),
    ),
  );
  return (
    <>
      <PageHeader
        title="Classes"
        description="Your weekly timetable. Members book a place in the app up to 7 days ahead; you see who's coming to each class."
      />
      <ClassesBoard
        canManage={canManage}
        timetable={timetable}
        sessions={upcoming.sessions}
        today={upcoming.today}
        trainers={trainers.map((t) => ({ id: t.id, fullName: t.fullName }))}
      />
    </>
  );
}
