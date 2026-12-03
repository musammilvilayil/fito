import "server-only";
import type { z } from "zod";
import { addDays, type ISODate } from "@/shared/dates";
import {
  MAX_PERMANENT_PARTNERS,
  type PartnerScope,
  type partnerCheerSchema,
  type partnerInviteSchema,
  type partnerPrefsSchema,
  type partnerReportSchema,
  type partnerResponseSchema,
} from "@/shared/schemas/partners";
import { hasPermission, type GymContext } from "../../auth/context";
import { rateLimit } from "../../auth/session";
import { escapeRegex, type Tx } from "../../db/scope";
import type { MemberDoc, PartnerLinkDoc } from "../../db/types";
import { badRequest, conflict, forbidden, notFound } from "../../errors";
import { audit } from "../audit";
import { gymToday } from "../members/service";
import { notify, notifyStaff } from "../notifications/service";

/**
 * Personal workout partners: two members of the same gym who choose to
 * motivate each other. Not business partners.
 *
 * - Permanent partners stay until either side removes them; temporary
 *   partners exist for one session window and expire on their own (they
 *   never touch a permanent partnership).
 * - Each side decides what it shares (link.shares[memberId]); nothing is
 *   shared by default, and health data is never shareable.
 * - Records stay separate: the feed reads each person's own logs through
 *   the scopes they granted, at read time, so revoking is immediate.
 * - Block hides both people from each other and ends every link; reports go
 *   to the gym's managers.
 */

const OPEN: PartnerLinkDoc["status"][] = ["pending", "active"];

function me(ctx: GymContext): string {
  if (!ctx.memberId) throw forbidden("Workout partners are for members.");
  return ctx.memberId;
}

/** "Asha Nair" → "Asha N." (discovery and invites never show full names or contacts). */
export function publicName(fullName: string) {
  const parts = fullName.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts.at(-1)![0]!.toUpperCase()}.` : parts[0]!;
}

const pairKey = (a: string, b: string) => [a, b].sort().join("|");
const otherSide = (l: PartnerLinkDoc, memberId: string) => (l.requesterMemberId === memberId ? l.addresseeMemberId : l.requesterMemberId);
const involving = (memberId: string) => ({ $or: [{ requesterMemberId: memberId }, { addresseeMemberId: memberId }] });

async function blockedEitherWay(tx: Tx, a: string, b: string) {
  return tx.partnerBlocks.exists({
    $or: [
      { blockerMemberId: a, blockedMemberId: b },
      { blockerMemberId: b, blockedMemberId: a },
    ],
  });
}

/** Temporary sessions past their end, and pending ones whose window passed, expire. */
async function expireSessions(tx: Tx, memberId: string) {
  await tx.partnerLinks.updateMany(
    { ...involving(memberId), kind: "temporary", status: { $in: OPEN }, "window.endsAt": { $lt: new Date() } },
    { $set: { status: "expired", endedAt: new Date() } },
  );
}

/* -------------------------------------------------------------- prefs */

export async function getPartnerPrefs(tx: Tx, ctx: GymContext) {
  const m = await tx.members.findOne({ _id: me(ctx) }, { projection: { partnerPrefs: 1 } });
  return { discoverable: m?.partnerPrefs?.discoverable ?? false, headline: m?.partnerPrefs?.headline ?? null };
}

export async function setPartnerPrefs(tx: Tx, ctx: GymContext, input: z.output<typeof partnerPrefsSchema>) {
  await tx.members.updateOne({ _id: me(ctx) }, { $set: { partnerPrefs: { discoverable: input.discoverable, headline: input.headline }, updatedAt: new Date() } });
  return input;
}

/* ---------------------------------------------------------- discovery */

/** Members of this gym who chose to be discoverable (minus blocks and current partners). */
export async function discoverPartners(tx: Tx, ctx: GymContext, q: string | undefined) {
  const self = me(ctx);
  const blocks = await tx.partnerBlocks.find({ $or: [{ blockerMemberId: self }, { blockedMemberId: self }] }).toArray();
  const hidden = new Set([self, ...blocks.map((b) => (b.blockerMemberId === self ? b.blockedMemberId : b.blockerMemberId))]);
  const linked = await tx.partnerLinks.find({ ...involving(self), kind: "permanent", status: { $in: OPEN } }).toArray();
  for (const l of linked) hidden.add(otherSide(l, self));
  const term = (q ?? "").trim();
  const rows = await tx.members
    .find(
      {
        "partnerPrefs.discoverable": true,
        status: "active",
        userId: { $type: "string" },
        _id: { $nin: [...hidden] },
        ...(term ? { $or: [{ fullName: new RegExp(escapeRegex(term), "i") }, { "partnerPrefs.headline": new RegExp(escapeRegex(term), "i") }] } : {}),
      },
      { projection: { fullName: 1, partnerPrefs: 1, batch: 1 } },
    )
    .sort({ fullName: 1 })
    .limit(30)
    .toArray();
  return rows.map((m) => ({ memberId: m._id, name: publicName(m.fullName), headline: m.partnerPrefs?.headline ?? null, batch: m.batch }));
}

/* ------------------------------------------------------------ invites */

export async function invitePartner(tx: Tx, ctx: GymContext, input: z.output<typeof partnerInviteSchema>) {
  const self = me(ctx);
  await rateLimit(`partner-invite:${self}`, 20, 86_400);
  const target = input.memberId
    ? await tx.members.findOne({ _id: input.memberId, status: "active" })
    : await tx.members.findOne({ memberCode: input.memberCode!.toUpperCase(), status: "active" });
  // Without a member code, only people who opted into discovery can be invited.
  if (!target || !target.userId || (input.memberId && !target.partnerPrefs?.discoverable)) throw notFound("We couldn't find that member. Check the member code.");
  if (target._id === self) throw badRequest("You can't partner with yourself.");
  if (await blockedEitherWay(tx, self, target._id)) throw notFound("We couldn't find that member. Check the member code.");
  await expireSessions(tx, self);

  const now = new Date();
  let window: PartnerLinkDoc["window"] = null;
  if (input.kind === "temporary") {
    if (input.endsAt! <= now) throw badRequest("Pick a session that hasn't ended yet.", { fieldErrors: { endsAt: "Already over" } });
    if (input.startsAt!.getTime() > now.getTime() + 7 * 86_400_000) throw badRequest("Sessions can be planned up to 7 days ahead.", { fieldErrors: { startsAt: "Within the next 7 days" } });
    window = { startsAt: input.startsAt!, endsAt: input.endsAt! };
  } else {
    const count = await tx.partnerLinks.countDocuments({ ...involving(self), kind: "permanent", status: "active" });
    if (count >= MAX_PERMANENT_PARTNERS) throw badRequest(`You can have up to ${MAX_PERMANENT_PARTNERS} workout partners.`);
  }

  let link: PartnerLinkDoc;
  try {
    link = await tx.partnerLinks.insertOne({
      kind: input.kind,
      requesterMemberId: self,
      addresseeMemberId: target._id,
      pairKey: pairKey(self, target._id),
      status: "pending",
      shares: { [self]: input.shares, [target._id]: [] },
      window,
      session: input.kind === "temporary" ? { title: input.title ?? "Workout together", note: input.message, workoutDayKey: null } : null,
      message: input.message,
      createdAt: now,
      respondedAt: null,
      endedAt: null,
      endedByMemberId: null,
    });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw conflict("You're already partners, or an invite is waiting.");
    throw err;
  }
  const from = await tx.members.findOne({ _id: self }, { projection: { fullName: 1 } });
  await notify(tx, ctx, [
    {
      userId: target.userId,
      type: "partner.invite",
      title: input.kind === "temporary" ? `${publicName(from!.fullName)} invited you to train together` : `${publicName(from!.fullName)} wants to be your workout partner`,
      body: input.message,
      link: "/me/partners",
    },
  ]);
  return { id: link._id, status: link.status };
}

async function myLink(tx: Tx, ctx: GymContext, linkId: string) {
  const self = me(ctx);
  const link = await tx.partnerLinks.findOne({ _id: linkId, ...involving(self) });
  if (!link) throw notFound("Partner link not found.");
  return { self, link, other: otherSide(link, self) };
}

export async function respondToInvite(tx: Tx, ctx: GymContext, linkId: string, input: z.output<typeof partnerResponseSchema>) {
  await expireSessions(tx, me(ctx));
  const { self, link } = await myLink(tx, ctx, linkId);
  if (link.addresseeMemberId !== self) throw forbidden("Only the invited member can answer.");
  if (link.status !== "pending") throw conflict("This invite is no longer open.");
  if (input.accept && (await blockedEitherWay(tx, self, link.requesterMemberId))) throw conflict("This invite is no longer open.");
  if (input.accept && link.kind === "permanent") {
    const count = await tx.partnerLinks.countDocuments({ ...involving(self), kind: "permanent", status: "active" });
    if (count >= MAX_PERMANENT_PARTNERS) throw badRequest(`You can have up to ${MAX_PERMANENT_PARTNERS} workout partners.`);
  }
  const now = new Date();
  await tx.partnerLinks.updateOne(
    { _id: link._id, status: "pending" },
    { $set: { status: input.accept ? "active" : "declined", respondedAt: now, [`shares.${self}`]: input.accept ? input.shares : [] } },
  );
  if (input.accept) {
    const [requester, addressee] = [await tx.members.findOne({ _id: link.requesterMemberId }), await tx.members.findOne({ _id: self })];
    if (requester?.userId) {
      await notify(tx, ctx, [{ userId: requester.userId, type: "partner.accepted", title: `${publicName(addressee!.fullName)} accepted your invite`, link: "/me/partners" }]);
    }
  }
  return { status: input.accept ? "active" : "declined" };
}

/** Each side changes only what it shares; the change applies at once. */
export async function updateShares(tx: Tx, ctx: GymContext, linkId: string, shares: PartnerScope[]) {
  const { self, link } = await myLink(tx, ctx, linkId);
  if (!OPEN.includes(link.status)) throw conflict("This partnership has ended.");
  await tx.partnerLinks.updateOne({ _id: link._id }, { $set: { [`shares.${self}`]: shares } });
  return { shares };
}

/** Remove a partner, end a session early, or withdraw an invite. */
export async function endLink(tx: Tx, ctx: GymContext, linkId: string) {
  const { self, link } = await myLink(tx, ctx, linkId);
  if (!OPEN.includes(link.status)) return { status: link.status };
  const status: PartnerLinkDoc["status"] = link.status === "pending" ? (link.requesterMemberId === self ? "cancelled" : "declined") : link.kind === "permanent" ? "removed" : "ended";
  await tx.partnerLinks.updateOne({ _id: link._id }, { $set: { status, endedAt: new Date(), endedByMemberId: self } });
  return { status };
}

/* -------------------------------------------------------- block/report */

export async function blockMember(tx: Tx, ctx: GymContext, memberId: string) {
  const self = me(ctx);
  if (memberId === self) throw badRequest("You can't block yourself.");
  if (!(await tx.members.exists({ _id: memberId }))) throw notFound("Member not found.");
  if (!(await tx.partnerBlocks.exists({ blockerMemberId: self, blockedMemberId: memberId }))) {
    await tx.partnerBlocks.insertOne({ blockerMemberId: self, blockedMemberId: memberId, createdAt: new Date() });
  }
  await tx.partnerLinks.updateMany(
    { pairKey: pairKey(self, memberId), status: { $in: OPEN } },
    { $set: { status: "ended", endedAt: new Date(), endedByMemberId: self } },
  );
  return { blocked: true };
}

export async function unblockMember(tx: Tx, ctx: GymContext, memberId: string) {
  await tx.partnerBlocks.deleteOne({ blockerMemberId: me(ctx), blockedMemberId: memberId });
  return { blocked: false };
}

export async function listBlocked(tx: Tx, ctx: GymContext) {
  const rows = await tx.partnerBlocks.find({ blockerMemberId: me(ctx) }).sort({ createdAt: -1 }).toArray();
  const names = new Map((await tx.members.find({ _id: { $in: rows.map((r) => r.blockedMemberId) } }, { projection: { fullName: 1 } }).toArray()).map((m) => [m._id, m.fullName]));
  return rows.map((r) => ({ memberId: r.blockedMemberId, name: publicName(names.get(r.blockedMemberId) ?? "Member"), since: r.createdAt }));
}

export async function reportMember(tx: Tx, ctx: GymContext, input: z.output<typeof partnerReportSchema>) {
  const self = me(ctx);
  if (input.memberId === self) throw badRequest("You can't report yourself.");
  await rateLimit(`partner-report:${self}`, 10, 86_400);
  const target = await tx.members.findOne({ _id: input.memberId });
  if (!target) throw notFound("Member not found.");
  const report = await tx.partnerReports.insertOne({
    reporterMemberId: self,
    reportedMemberId: input.memberId,
    reason: input.reason,
    details: input.details,
    status: "open",
    reviewedByUserId: null,
    createdAt: new Date(),
  });
  if (input.block) await blockMember(tx, ctx, input.memberId);
  await notifyStaff(tx, ctx.gym.id, ["owner", "manager"], {
    type: "safety.partner_report",
    title: "A member reported another member",
    body: "Review it under Members → Partner reports.",
    link: "/members/partner-reports",
  });
  return { id: report._id };
}

/** Staff: reports to review (names shown to managers only). */
export async function listPartnerReports(tx: Tx, ctx: GymContext) {
  if (!hasPermission(ctx, "members.manage")) throw forbidden();
  const rows = await tx.partnerReports.find().sort({ status: 1, createdAt: -1 }).limit(100).toArray();
  const ids = [...new Set(rows.flatMap((r) => [r.reporterMemberId, r.reportedMemberId]))];
  const names = new Map((await tx.members.find({ _id: { $in: ids } }, { projection: { fullName: 1, memberCode: 1 } }).toArray()).map((m) => [m._id, m]));
  const who = (id: string) => ({ id, name: names.get(id)?.fullName ?? "Former member", code: names.get(id)?.memberCode ?? null });
  return rows.map((r) => ({ id: r._id, reporter: who(r.reporterMemberId), reported: who(r.reportedMemberId), reason: r.reason, details: r.details, status: r.status, createdAt: r.createdAt }));
}

export async function reviewPartnerReport(tx: Tx, ctx: GymContext, reportId: string, status: "reviewed" | "dismissed") {
  if (!hasPermission(ctx, "members.manage")) throw forbidden();
  const r = await tx.partnerReports.updateOne({ _id: reportId }, { $set: { status, reviewedByUserId: ctx.user.id } });
  if (r.matchedCount === 0) throw notFound("Report not found.");
  await audit(tx, ctx, `partner_report.${status}`, "partner_report", reportId);
  return { status };
}

/* --------------------------------------------------------- my partners */

/** Partners, sessions and invites, with what each side shares. */
export async function myPartners(tx: Tx, ctx: GymContext) {
  const self = me(ctx);
  await expireSessions(tx, self);
  const links = await tx.partnerLinks.find({ ...involving(self), status: { $in: OPEN } }).sort({ createdAt: -1 }).toArray();
  const others = await tx.members
    .find({ _id: { $in: links.map((l) => otherSide(l, self)) } }, { projection: { fullName: 1, partnerPrefs: 1 } })
    .toArray();
  const byId = new Map(others.map((m) => [m._id, m]));
  const view = (l: PartnerLinkDoc) => {
    const other = otherSide(l, self);
    return {
      id: l._id,
      kind: l.kind,
      status: l.status,
      incoming: l.addresseeMemberId === self,
      partner: { memberId: other, name: publicName(byId.get(other)?.fullName ?? "Member"), headline: byId.get(other)?.partnerPrefs?.headline ?? null },
      iShare: l.shares[self] ?? [],
      theyShare: l.shares[other] ?? [],
      window: l.window,
      session: l.session,
      message: l.message,
      createdAt: l.createdAt,
    };
  };
  const now = Date.now();
  const all = links.map(view);
  return {
    partners: all.filter((l) => l.kind === "permanent" && l.status === "active"),
    sessions: all.filter((l) => l.kind === "temporary" && l.status === "active"),
    liveSessionIds: all.filter((l) => l.kind === "temporary" && l.status === "active" && l.window && l.window.startsAt.getTime() <= now).map((l) => l.id),
    incoming: all.filter((l) => l.status === "pending" && l.incoming),
    outgoing: all.filter((l) => l.status === "pending" && !l.incoming),
  };
}

/* ---------------------------------------------------------------- feed */

type FeedItem =
  | { kind: "workout"; at: string; partner: string; linkId: string; title: string; completed: number; total: number; ref: string }
  | { kind: "milestone"; at: string; partner: string; linkId: string; title: string; ref: string }
  | { kind: "progress"; at: string; partner: string; linkId: string; title: string; ref: string }
  | { kind: "attendance"; at: string; partner: string; linkId: string; title: string; ref: string };

const MILESTONES = [1, 5, 10, 25, 50, 100, 150, 200, 300, 500];

async function dayTitles(tx: Tx, planIds: string[]) {
  const versions = await tx.workoutPlanVersions.find({ planId: { $in: planIds } }, { projection: { planId: 1, version: 1, content: 1 } }).toArray();
  const map = new Map<string, string>();
  for (const v of versions) {
    for (const d of ((v.content as { days?: { key: string; title: string }[] })?.days ?? [])) map.set(`${v.planId}:${v.version}:${d.key}`, d.title);
  }
  return map;
}

function streakOf(dates: Set<string>, today: ISODate) {
  let n = 0;
  let cursor = dates.has(today) ? today : addDays(today, -1);
  while (dates.has(cursor)) {
    n++;
    cursor = addDays(cursor, -1);
  }
  return n;
}

/**
 * What partners currently share with me, read live from their own records.
 * Temporary partners only show activity inside the session window.
 */
export async function partnerFeed(tx: Tx, ctx: GymContext) {
  const self = me(ctx);
  await expireSessions(tx, self);
  const now = new Date();
  const today = gymToday(ctx);
  const links = await tx.partnerLinks.find({ ...involving(self), status: "active" }).toArray();
  const items: FeedItem[] = [];
  const statuses: { linkId: string; partner: string; atGymNow: boolean | null; visitStreak: number | null; workoutsThisWeek: number | null; mineThisWeek: number | null }[] = [];
  const weekStart = (() => {
    const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
    return addDays(today, -dow);
  })();
  const minutes = ctx.gym.settings.sessionMinutes ?? 90;
  const mineThisWeek = await tx.workoutLogs.countDocuments({ memberId: self, performedOn: { $gte: weekStart } });

  for (const l of links) {
    if (l.kind === "temporary" && l.window && l.window.startsAt > now) continue;
    const other = otherSide(l, self);
    const scopes = new Set(l.shares[other] ?? []);
    const member = (await tx.members.findOne({ _id: other, status: "active" }, { projection: { fullName: 1 } })) as Pick<MemberDoc, "_id" | "fullName"> | null;
    if (!member || scopes.size === 0) {
      if (member) statuses.push({ linkId: l._id, partner: publicName(member.fullName), atGymNow: null, visitStreak: null, workoutsThisWeek: null, mineThisWeek: null });
      continue;
    }
    const name = publicName(member.fullName);
    // Temporary partners see only the session window; permanent ones the last two weeks.
    const fromDate = l.kind === "temporary" && l.window ? l.window.startsAt : new Date(now.getTime() - 14 * 86_400_000);
    const toDate = l.kind === "temporary" && l.window ? l.window.endsAt : now;
    // Sessions can cross midnight, so they go by the window alone.
    const dayFilter = l.kind === "temporary" ? {} : { performedOn: { $gte: addDays(today, -14) } };

    let workoutsThisWeek: number | null = null;
    if (scopes.has("workouts")) {
      const logs = await tx.workoutLogs
        .find({ memberId: other, ...dayFilter, updatedAt: { $gte: fromDate, $lte: toDate } })
        .sort({ updatedAt: -1 })
        .limit(10)
        .toArray();
      const titles = await dayTitles(tx, [...new Set(logs.map((g) => g.planId))]);
      for (const g of logs) {
        items.push({
          kind: "workout",
          at: g.updatedAt.toISOString(),
          partner: name,
          linkId: l._id,
          title: titles.get(`${g.planId}:${g.planVersion}:${g.dayKey}`) ?? `Day ${g.dayKey}`,
          completed: g.completedExercises,
          total: g.totalExercises,
          ref: `workout:${g._id}`,
        });
      }
      // The weekly challenge compares only when both of you share workouts.
      if ((l.shares[self] ?? []).includes("workouts")) workoutsThisWeek = await tx.workoutLogs.countDocuments({ memberId: other, performedOn: { $gte: weekStart } });
    }
    if (scopes.has("milestones")) {
      const total = await tx.workoutLogs.countDocuments({ memberId: other });
      const latest = await tx.workoutLogs.findOne({ memberId: other }, { sort: { updatedAt: -1 } });
      if (MILESTONES.includes(total) && latest && latest.updatedAt >= fromDate) {
        items.push({ kind: "milestone", at: latest.updatedAt.toISOString(), partner: name, linkId: l._id, title: total === 1 ? "Logged their first workout" : `Reached ${total} workouts`, ref: `milestone:${other}:${total}` });
      }
    }
    if (scopes.has("progress")) {
      const entries = await tx.progressEntries
        .find({ memberId: other, weightKg: { $ne: null }, recordedOn: { $gte: addDays(today, -30) } }, { projection: { weightKg: 1, recordedOn: 1, createdAt: 1 } })
        .sort({ recordedOn: 1 })
        .toArray();
      if (entries.length >= 2) {
        const change = Math.round((entries.at(-1)!.weightKg! - entries[0]!.weightKg!) * 10) / 10;
        items.push({
          kind: "progress",
          at: entries.at(-1)!.createdAt.toISOString(),
          partner: name,
          linkId: l._id,
          title: change === 0 ? "Weight steady over 30 days" : `${change > 0 ? "+" : "−"}${Math.abs(change)} kg over 30 days`,
          ref: `progress:${entries.at(-1)!._id}`,
        });
      }
    }
    let atGymNow: boolean | null = null;
    let visitStreak: number | null = null;
    if (scopes.has("attendance")) {
      atGymNow = await tx.attendance.exists({ memberId: other, checkOutAt: null, checkInAt: { $gt: new Date(now.getTime() - minutes * 60_000) } });
      const dates = new Set(
        (await tx.attendance.find({ memberId: other, checkInDate: { $gte: addDays(today, -60) } }, { projection: { checkInDate: 1 } }).toArray()).map((a) => a.checkInDate),
      );
      visitStreak = streakOf(dates, today);
      if (visitStreak >= 3 && scopes.has("milestones")) {
        items.push({ kind: "attendance", at: now.toISOString(), partner: name, linkId: l._id, title: `${visitStreak}-day gym streak`, ref: `streak:${other}:${visitStreak}` });
      }
    }
    statuses.push({ linkId: l._id, partner: name, atGymNow, visitStreak, workoutsThisWeek, mineThisWeek: workoutsThisWeek === null ? null : mineThisWeek });
  }

  const cheers = await tx.partnerCheers.find({ toMemberId: self, createdAt: { $gte: new Date(now.getTime() - 14 * 86_400_000) } }).sort({ createdAt: -1 }).limit(20).toArray();
  const cheerNames = new Map((await tx.members.find({ _id: { $in: cheers.map((c) => c.fromMemberId) } }, { projection: { fullName: 1 } }).toArray()).map((m) => [m._id, publicName(m.fullName)]));
  return {
    items: items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40),
    statuses,
    cheers: cheers.map((c) => ({ id: c._id, from: cheerNames.get(c.fromMemberId) ?? "A partner", emoji: c.emoji, message: c.message, at: c.createdAt })),
  };
}

export async function sendCheer(tx: Tx, ctx: GymContext, linkId: string, input: z.output<typeof partnerCheerSchema>) {
  await expireSessions(tx, me(ctx));
  const { self, link, other } = await myLink(tx, ctx, linkId);
  if (link.status !== "active") throw conflict("You can cheer active partners only.");
  await rateLimit(`partner-cheer:${self}`, 40, 86_400);
  const cheer = await tx.partnerCheers.insertOne({ linkId, fromMemberId: self, toMemberId: other, emoji: input.emoji, message: input.message, ref: input.ref ?? null, createdAt: new Date() });
  const [from, to] = [await tx.members.findOne({ _id: self }, { projection: { fullName: 1 } }), await tx.members.findOne({ _id: other }, { projection: { userId: 1 } })];
  if (to?.userId) {
    await notify(tx, ctx, [{ userId: to.userId, type: "partner.cheer", title: `${publicName(from!.fullName)} cheered you on`, body: input.message, link: "/me/partners" }]);
  }
  return { id: cheer._id };
}
