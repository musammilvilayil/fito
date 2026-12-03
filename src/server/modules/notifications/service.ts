import "server-only";
import type { StaffRole } from "@/shared/permissions";
import { notificationCategory, type NotificationCategory } from "@/shared/notifications";
import type { GymContext } from "../../auth/context";
import { sequential, withId, type Tx } from "../../db/scope";
import type { NotificationPrefs } from "../../db/types";

type NewNotification = { userId: string; type: string; title: string; body?: string | null; link?: string | null };

/** Recipients who turned a category off don't get it (security notices can't be turned off). */
async function filterByPrefs(tx: Tx, items: NewNotification[]): Promise<NewNotification[]> {
  const ids = [...new Set(items.map((i) => i.userId))];
  if (ids.length === 0) return [];
  const users = await tx.users.find({ _id: { $in: ids } }, { projection: { notificationPrefs: 1 } }).toArray();
  const prefs = new Map(users.map((u) => [u._id, u.notificationPrefs?.categories ?? {}]));
  return items.filter((i) => {
    const cat = notificationCategory(i.type);
    return cat === "account" || prefs.get(i.userId)?.[cat] !== false;
  });
}

async function insert(tx: Tx, gymId: string, items: NewNotification[]) {
  const rows = await filterByPrefs(tx, items);
  if (rows.length === 0) return;
  const now = new Date();
  await tx.forGym(gymId).notifications.insertMany(
    rows.map((i) => ({ userId: i.userId, type: i.type, title: i.title, body: i.body ?? null, link: i.link ?? null, readAt: null, createdAt: now })),
  );
}

/**
 * In-app notifications. Delivery channels beyond the app (push, SMS,
 * WhatsApp API) plug in here later; today staff use WhatsApp share links.
 */
export async function notify(tx: Tx, ctx: GymContext, items: NewNotification[]) {
  await insert(
    tx,
    ctx.gym.id,
    items.filter((i) => i.userId && i.userId !== ctx.user.id),
  );
}

/** Same, for a gym other than the request's (transfers) or outside a request. */
export async function notifyInGym(tx: Tx, gymId: string, items: NewNotification[]) {
  await insert(tx, gymId, items.filter((i) => i.userId));
}

/** Notifies the gym's active staff with the given roles. */
export async function notifyStaff(
  tx: Tx,
  gymId: string,
  roles: StaffRole[],
  item: Omit<NewNotification, "userId">,
  exceptUserId?: string,
) {
  const staff = await tx
    .forGym(gymId)
    .gymStaff.find({ status: "active", userId: { $type: "string" }, role: { $in: roles } }, { projection: { userId: 1 } })
    .toArray();
  const userIds = [...new Set(staff.map((s) => s.userId!))].filter((u) => u !== exceptUserId);
  await insert(tx, gymId, userIds.map((userId) => ({ ...item, userId })));
}

async function staffUserId(tx: Tx, staffId: string) {
  const s = await tx.gymStaff.findOne({ _id: staffId }, { projection: { userId: 1 } });
  return s?.userId ?? null;
}

async function memberInfo(tx: Tx, memberId: string) {
  return tx.members.findOne({ _id: memberId }, { projection: { userId: 1, fullName: 1 } });
}

export async function notifyMember(tx: Tx, ctx: GymContext, memberId: string, item: Omit<NewNotification, "userId">) {
  const member = await memberInfo(tx, memberId);
  if (member?.userId) await notify(tx, ctx, [{ ...item, userId: member.userId }]);
}

export async function notifyTrainerAssigned(tx: Tx, ctx: GymContext, memberId: string, trainerStaffId: string) {
  const [trainerUser, member] = await sequential(() => staffUserId(tx, trainerStaffId), () => memberInfo(tx, memberId));
  if (!member) return;
  const trainer = await tx.gymStaff.findOne({ _id: trainerStaffId }, { projection: { fullName: 1 } });
  const items: NewNotification[] = [];
  if (trainerUser) {
    items.push({ userId: trainerUser, type: "trainer.assigned", title: `New member assigned: ${member.fullName}`, link: `/members/${memberId}` });
  }
  if (member.userId && trainer) {
    items.push({ userId: member.userId, type: "trainer.assigned", title: `${trainer.fullName} is now your trainer`, link: "/me" });
  }
  await notify(tx, ctx, items);
}

export async function notifyPlanSubmitted(tx: Tx, ctx: GymContext, planId: string, memberName: string, trainerStaffId: string | null) {
  if (!trainerStaffId) return;
  const userId = await staffUserId(tx, trainerStaffId);
  if (!userId) return;
  await notify(tx, ctx, [{ userId, type: "plan.review", title: `Workout plan for ${memberName} needs your review`, link: `/workouts/${planId}` }]);
}

export async function notifyPlanApproved(tx: Tx, ctx: GymContext, memberId: string, planName: string) {
  await notifyMember(tx, ctx, memberId, { type: "plan.approved", title: `Your new workout plan is ready: ${planName}`, link: "/me/workouts" });
}

export async function listNotifications(tx: Tx, ctx: GymContext, limit = 30) {
  const items = (await tx.notifications.find({ userId: ctx.user.id }).sort({ createdAt: -1 }).limit(limit).toArray()).map(withId);
  const unread = await tx.notifications.countDocuments({ userId: ctx.user.id, readAt: null });
  return { items, unread };
}

export async function markRead(tx: Tx, ctx: GymContext, ids: string[] | "all") {
  await tx.notifications.updateMany(
    { userId: ctx.user.id, readAt: null, ...(ids === "all" ? {} : { _id: { $in: ids } }) },
    { $set: { readAt: new Date() } },
  );
}

export async function getNotificationPrefs(tx: Tx, userId: string): Promise<Record<NotificationCategory, boolean>> {
  const u = await tx.users.findOne({ _id: userId }, { projection: { notificationPrefs: 1 } });
  const c = u?.notificationPrefs?.categories ?? {};
  return {
    account: true,
    membership: c.membership !== false,
    workouts: c.workouts !== false,
    partners: c.partners !== false,
    announcements: c.announcements !== false,
    gym: c.gym !== false,
    business: c.business !== false,
  };
}

export async function setNotificationPrefs(tx: Tx, userId: string, categories: Partial<Record<NotificationCategory, boolean>>) {
  const { account: _account, ...rest } = categories;
  const prefs: NotificationPrefs = { categories: rest };
  await tx.users.updateOne({ _id: userId }, { $set: { notificationPrefs: prefs, updatedAt: new Date() } });
  return getNotificationPrefs(tx, userId);
}
