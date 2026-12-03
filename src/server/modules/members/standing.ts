import "server-only";
import { diffDays, type ISODate } from "@/shared/dates";
import type { MemberStanding } from "@/shared/membership";
import type { Tx } from "../../db/scope";
import type { MembershipDoc } from "../../db/types";

export type CurrentMembership = {
  id: string;
  planName: string;
  startDate: ISODate;
  endDate: ISODate;
  frozenSince: ISODate | null;
  /** Furthest end date across active memberships, so a member who already renewed is not "expiring". */
  validUntil: ISODate;
};

type MembershipLite = Pick<MembershipDoc, "_id" | "memberId" | "planName" | "startDate" | "endDate" | "frozenSince">;

/**
 * The membership that matters today: current, else upcoming, else the latest
 * past one (active memberships only).
 */
export function pickCurrent(list: MembershipLite[], today: ISODate): CurrentMembership | null {
  if (list.length === 0) return null;
  const rank = (m: MembershipLite) => (m.startDate <= today && m.endDate >= today ? 2 : m.startDate > today ? 1 : 0);
  const sorted = [...list].sort((a, b) => rank(b) - rank(a) || (a.endDate < b.endDate ? 1 : a.endDate > b.endDate ? -1 : 0));
  const cm = sorted[0]!;
  const validUntil = list.reduce((max, m) => (m.endDate > max ? m.endDate : max), list[0]!.endDate);
  return { id: cm._id, planName: cm.planName, startDate: cm.startDate, endDate: cm.endDate, frozenSince: cm.frozenSince, validUntil };
}

export function standingOf(status: "active" | "inactive", cm: CurrentMembership | null, today: ISODate, soonDays: number): MemberStanding {
  if (status === "inactive") return "inactive";
  if (!cm) return "none";
  if (cm.frozenSince) return "frozen";
  if (cm.startDate > today) return "upcoming";
  if (cm.endDate < today) return "expired";
  if (diffDays(today, cm.validUntil) < soonDays) return "expiring";
  return "active";
}

/** Current membership for each of the given members (one query). */
export async function currentMemberships(tx: Tx, memberIds: string[], today: ISODate): Promise<Map<string, CurrentMembership>> {
  const result = new Map<string, CurrentMembership>();
  if (memberIds.length === 0) return result;
  const rows = await tx.memberships
    .find(
      { memberId: { $in: memberIds }, state: "active" },
      { projection: { memberId: 1, planName: 1, startDate: 1, endDate: 1, frozenSince: 1 } },
    )
    .toArray();
  const byMember = new Map<string, MembershipLite[]>();
  for (const r of rows) {
    const list = byMember.get(r.memberId) ?? [];
    list.push(r);
    byMember.set(r.memberId, list);
  }
  for (const [memberId, list] of byMember) {
    const cm = pickCurrent(list, today);
    if (cm) result.set(memberId, cm);
  }
  return result;
}
