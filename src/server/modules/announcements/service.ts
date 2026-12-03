import "server-only";
import type { z } from "zod";
import { addDays } from "@/shared/dates";
import type { announcementSchema } from "@/shared/schemas/announcement";
import { requirePermission, type GymContext } from "../../auth/context";
import { withId, type Tx } from "../../db/scope";
import type { AnnouncementDoc } from "../../db/types";
import { badRequest, notFound } from "../../errors";
import { audit } from "../audit";
import { gymToday } from "../members/service";
import { notify } from "../notifications/service";
import { zonedTime } from "../gym-time";

const MAX_ACTIVE = 20;

const audienceFor = (ctx: GymContext): AnnouncementDoc["audience"][] =>
  ctx.role === "member" ? ["everyone", "members"] : ["everyone", "staff", ...(ctx.permissions.has("announcements.manage") ? (["members"] as const) : [])];

const active = () => ({ $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] });

/** Announcements this person should see now: pinned first, newest first. */
export async function listAnnouncements(tx: Tx, ctx: GymContext) {
  const rows = await tx.announcements
    .find({ audience: { $in: audienceFor(ctx) }, ...active() })
    .sort({ pinned: -1, createdAt: -1 })
    .limit(MAX_ACTIVE)
    .toArray();
  return rows.map(withId);
}

export async function createAnnouncement(tx: Tx, ctx: GymContext, input: z.output<typeof announcementSchema>) {
  requirePermission(ctx, "announcements.manage");
  const today = gymToday(ctx);
  if (input.showUntil && input.showUntil < today) throw badRequest("Pick today or a later date.", { fieldErrors: { showUntil: "In the past" } });
  if ((await tx.announcements.countDocuments(active())) >= MAX_ACTIVE) throw badRequest(`You can have up to ${MAX_ACTIVE} live announcements. Remove an old one first.`);
  const row = await tx.announcements.insertOne({
    title: input.title,
    body: input.body,
    audience: input.audience,
    pinned: input.pinned,
    createdByUserId: ctx.user.id,
    createdByName: ctx.user.fullName,
    createdAt: new Date(),
    // Shows through the end of the chosen gym-local day.
    expiresAt: input.showUntil ? zonedTime(addDays(input.showUntil, 1), "00:00", ctx.gym.timezone) : null,
  });
  if (input.notify) {
    const recipients = new Set<string>();
    if (input.audience !== "staff") {
      for (const m of await tx.members.find({ status: "active", userId: { $type: "string" } }, { projection: { userId: 1 } }).toArray()) recipients.add(m.userId!);
    }
    if (input.audience !== "members") {
      for (const s of await tx.gymStaff.find({ status: "active", userId: { $type: "string" } }, { projection: { userId: 1 } }).toArray()) recipients.add(s.userId!);
    }
    await notify(
      tx,
      ctx,
      [...recipients].map((userId) => ({ userId, type: "announcement.new", title: input.title, body: input.body.slice(0, 200), link: null })),
    );
  }
  await audit(tx, ctx, "announcement.create", "announcement", row._id, { audience: input.audience, notified: input.notify });
  return withId(row);
}

export async function setAnnouncementPinned(tx: Tx, ctx: GymContext, id: string, pinned: boolean) {
  requirePermission(ctx, "announcements.manage");
  const r = await tx.announcements.updateOne({ _id: id }, { $set: { pinned } });
  if (r.matchedCount === 0) throw notFound("Announcement not found.");
  return { pinned };
}

export async function removeAnnouncement(tx: Tx, ctx: GymContext, id: string) {
  requirePermission(ctx, "announcements.manage");
  const row = await tx.announcements.findOne({ _id: id });
  if (!row) throw notFound("Announcement not found.");
  await tx.announcements.deleteOne({ _id: id });
  await audit(tx, ctx, "announcement.remove", "announcement", id, { title: row.title });
  return { ok: true };
}
