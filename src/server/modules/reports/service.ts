import "server-only";
import { gstSplit } from "@/shared/gst";
import { addDays, addMonths, diffDays, type ISODate } from "@/shared/dates";
import { requirePermission, type GymContext } from "../../auth/context";
import { sequential, type Tx } from "../../db/scope";
import { badRequest } from "../../errors";
import { dailyCounts, hourlyCounts } from "../attendance/service";
import { membersWithStanding } from "../members/service";
import { gymToday } from "../members/service";
import { duesTotal } from "../payments/service";

/** Days after the old end date within which a new membership still counts as a renewal. */
export const RENEWAL_GRACE_DAYS = 30;

function monthKey(d: ISODate) {
  return d.slice(0, 7);
}

export async function getReport(tx: Tx, ctx: GymContext, range: { from?: ISODate; to?: ISODate }) {
  requirePermission(ctx, "reports.view");
  const today = gymToday(ctx);
  const to = range.to ?? today;
  const from = range.from ?? addDays(to, -29);
  if (to < from) throw badRequest("The end date is before the start date.");

  // Members today
  const standings = await membersWithStanding(tx, ctx, {});
  const by: Record<string, number> = {};
  for (const r of standings) by[r.standing] = (by[r.standing] ?? 0) + 1;
  const newInRange = standings.filter((r) => r.member.joinedOn >= from && r.member.joinedOn <= to).length;

  // Money in range
  const [money] = await tx.payments
    .aggregate<{ collected: number; refunded: number }>([
      { $match: { status: "completed", paidOn: { $gte: from, $lte: to } } },
      {
        $group: {
          _id: null,
          collected: { $sum: { $cond: [{ $eq: ["$kind", "payment"] }, "$amountPaise", 0] } },
          refunded: { $sum: { $cond: [{ $eq: ["$kind", "refund"] }, "$amountPaise", 0] } },
        },
      },
    ])
    .toArray();

  // Last 12 months (ending with the month of `to`)
  const lastMonth = `${monthKey(to)}-01`;
  const firstMonth = addMonths(lastMonth, -11);
  const revenueRows = await tx.payments
    .aggregate<{ _id: string; revenue: number }>([
      { $match: { status: "completed", paidOn: { $gte: firstMonth, $lte: `${monthKey(to)}-31` } } },
      {
        $group: {
          _id: { $substrBytes: ["$paidOn", 0, 7] },
          revenue: { $sum: { $cond: [{ $eq: ["$kind", "payment"] }, "$amountPaise", { $multiply: ["$amountPaise", -1] }] } },
        },
      },
    ])
    .toArray();
  const revenueByMonth = new Map(revenueRows.map((r) => [r._id, r.revenue]));
  const joinsByMonth = new Map<string, number>();
  for (const r of standings) joinsByMonth.set(monthKey(r.member.joinedOn), (joinsByMonth.get(monthKey(r.member.joinedOn)) ?? 0) + 1);
  const monthly: { month: string; revenue: number; newMembers: number }[] = [];
  for (let m = firstMonth; m <= lastMonth; m = addMonths(m, 1)) {
    monthly.push({ month: monthKey(m), revenue: revenueByMonth.get(monthKey(m)) ?? 0, newMembers: joinsByMonth.get(monthKey(m)) ?? 0 });
  }

  // Renewals: memberships whose period ended in the range (and has already ended)
  const renewalEnd = to < today ? to : addDays(today, -1);
  let renewals = { due: 0, renewed: 0 };
  if (renewalEnd >= from) {
    const ended = await tx.memberships
      .find({ state: "active", endDate: { $gte: from, $lte: renewalEnd } }, { projection: { memberId: 1, startDate: 1, endDate: 1 } })
      .toArray();
    const later = await tx.memberships
      .find({ state: "active", memberId: { $in: [...new Set(ended.map((e) => e.memberId))] } }, { projection: { memberId: 1, startDate: 1, renewedFromId: 1 } })
      .toArray();
    renewals = {
      due: ended.length,
      renewed: ended.filter((ms) =>
        later.some(
          (n) =>
            n.memberId === ms.memberId &&
            n._id !== ms._id &&
            (n.renewedFromId === ms._id || (n.startDate > ms.startDate && n.startDate <= addDays(ms.endDate, RENEWAL_GRACE_DAYS))),
        ),
      ).length,
    };
  }

  const [visits] = await tx.attendance
    .aggregate<{ total: number; uniqueMembers: number }>([
      { $match: { checkInDate: { $gte: from, $lte: to } } },
      { $group: { _id: null, total: { $sum: 1 }, members: { $addToSet: "$memberId" } } },
      { $project: { total: 1, uniqueMembers: { $size: "$members" } } },
    ])
    .toArray();

  const span = diffDays(from, to);
  const [daily, hourly, dues] = await sequential(
    () => (span <= 92 ? dailyCounts(tx, ctx, from, to) : Promise.resolve(null)),
    () => hourlyCounts(tx, ctx, from, to),
    () => duesTotal(tx, ctx),
  );

  // GST inside the money collected (each receipt split at its own rate, as printed).
  const taxed = await tx.payments
    .find({ status: "completed", paidOn: { $gte: from, $lte: to }, gstRatePercent: { $gt: 0 } }, { projection: { amountPaise: 1, kind: 1, gstRatePercent: 1 } })
    .toArray();
  const gst = { taxablePaise: 0, cgstPaise: 0, sgstPaise: 0, taxPaise: 0 };
  for (const t of taxed) {
    const s = gstSplit(t.amountPaise, t.gstRatePercent ?? 0);
    const sign = t.kind === "refund" ? -1 : 1;
    gst.taxablePaise += sign * s.taxablePaise;
    gst.cgstPaise += sign * s.cgstPaise;
    gst.sgstPaise += sign * s.sgstPaise;
    gst.taxPaise += sign * s.taxPaise;
  }

  const collected = money?.collected ?? 0;
  const refunded = money?.refunded ?? 0;
  return {
    from,
    to,
    today,
    members: {
      total: standings.length,
      active: (by.active ?? 0) + (by.expiring ?? 0) + (by.frozen ?? 0),
      expiring: by.expiring ?? 0,
      expired: by.expired ?? 0,
      noMembership: by.none ?? 0,
      newInRange,
    },
    revenue: { collected, refunded, net: collected - refunded, outstanding: dues.outstanding, membersWithDues: dues.membersWithDues },
    gst: taxed.length ? gst : null,
    monthly,
    renewals: { ...renewals, rate: renewals.due > 0 ? renewals.renewed / renewals.due : null, graceDays: RENEWAL_GRACE_DAYS },
    attendance: { total: visits?.total ?? 0, uniqueMembers: visits?.uniqueMembers ?? 0, daily, hourly },
  };
}
export type Report = Awaited<ReturnType<typeof getReport>>;
