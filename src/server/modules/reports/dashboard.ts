import "server-only";
import { addDays } from "@/shared/dates";
import type { MemberStanding } from "@/shared/membership";
import type { GymContext } from "../../auth/context";
import type { Tx } from "../../db/scope";
import { gymToday, membersWithStanding, soonDays } from "../members/service";

export type DashboardMember = {
  id: string;
  fullName: string;
  phone: string | null;
  memberCode: string;
  planName: string | null;
  validUntil: string | null;
  joinedOn: string;
  standing: MemberStanding;
};

/** Member-related numbers for the dashboard. Trainers only see their own members. */
export async function getMemberOverview(tx: Tx, ctx: GymContext) {
  const today = gymToday(ctx);
  const soon = soonDays(ctx);
  const monthStart = `${today.slice(0, 8)}01`;
  const rows = await membersWithStanding(tx, ctx, {}, { createdAt: -1 });

  const byStanding: Record<string, number> = {};
  for (const r of rows) byStanding[r.standing] = (byStanding[r.standing] ?? 0) + 1;
  const map = (r: (typeof rows)[number]): DashboardMember => ({
    id: r.member._id,
    fullName: r.member.fullName,
    phone: r.member.phone,
    memberCode: r.member.memberCode,
    planName: r.cm?.planName ?? null,
    validUntil: r.cm?.validUntil ?? null,
    joinedOn: r.member.joinedOn,
    standing: r.standing,
  });

  const expiringList = rows
    .filter(
      (r) =>
        r.member.status === "active" &&
        (r.standing === "expiring" || (r.standing === "expired" && r.cm !== null && r.cm.endDate >= addDays(today, -14))),
    )
    .sort((a, b) => (a.cm!.validUntil < b.cm!.validUntil ? -1 : a.cm!.validUntil > b.cm!.validUntil ? 1 : 0))
    .slice(0, 8)
    .map(map);

  const active = (byStanding.active ?? 0) + (byStanding.expiring ?? 0) + (byStanding.frozen ?? 0);
  return {
    today,
    soonDays: soon,
    total: rows.length,
    active,
    expiring: byStanding.expiring ?? 0,
    expired: byStanding.expired ?? 0,
    noMembership: byStanding.none ?? 0,
    newThisMonth: rows.filter((r) => r.member.joinedOn >= monthStart).length,
    expiringList,
    recentMembers: rows.slice(0, 6).map(map),
  };
}
