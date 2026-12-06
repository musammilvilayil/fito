import "server-only";
import { formatDate, todayIn, type ISODate } from "@/shared/dates";
import { formatINR } from "@/shared/money";
import { remindersDue, type ReminderKind } from "@/shared/reminders";
import { withScope, withoutTransaction } from "../../db/scope";
import type { GymDoc } from "../../db/types";
import { emailEnabled, emailLayout, sendEmail } from "../../email/send";
import { env } from "../../env";
import { logger } from "../../logger";
import { currentMemberships } from "../members/standing";
import { notifyInGym } from "../notifications/service";
import { duesByMember } from "../payments/service";

type Pending = { logId: string; to: string; subject: string; html: string; text: string };

function message(kind: ReminderKind, p: { gymName: string; validUntil: ISODate | null; today: ISODate; duePaise: number; payOnline: boolean }) {
  const action = p.payOnline ? "Renew in the FITO app or at the front desk" : "Renew at the front desk";
  const end = p.validUntil ? formatDate(p.validUntil) : "";
  switch (kind) {
    case "expiring_7":
      return { title: `Your membership ends on ${end}`, body: `${action} to keep checking in at ${p.gymName} without a break.` };
    case "expiring_1":
      return {
        title: p.validUntil === p.today ? "Your membership ends today" : "Your membership ends tomorrow",
        body: `${action} so your check-in keeps working at ${p.gymName}.`,
      };
    case "expired":
      return { title: "Your membership has ended", body: `It ended on ${end}. ${action} to start training at ${p.gymName} again.` };
    case "dues":
      return {
        title: `You have ${formatINR(p.duePaise)} due at ${p.gymName}`,
        body: p.payOnline ? "Pay it in the FITO app (Pay online) or at the front desk." : "Please clear it at the front desk on your next visit.",
      };
  }
}

/** Reminders for one gym: in-app notifications now, emails returned to send after the transaction. */
async function remindGym(gym: Pick<GymDoc, "_id" | "name" | "timezone" | "payouts">, now: Date) {
  const today = todayIn(gym.timezone, now);
  const payOnline = gym.payouts?.status === "active";
  const appUrl = env().APP_URL.replace(/\/$/, "");
  const canEmail = emailEnabled();

  return withScope({ gymId: gym._id }, async (tx) => {
    const members = await tx.members
      .find({ status: "active" }, { projection: { userId: 1, fullName: 1, email: 1 } })
      .toArray();
    if (members.length === 0) return { sent: 0, emails: [] as Pending[] };
    const current = await currentMemberships(tx, members.map((m) => m._id), today);
    const dues = new Map((await duesByMember(tx)).map((d) => [d.memberId, d]));
    const userIds = members.map((m) => m.userId).filter((u): u is string => Boolean(u));
    const users = new Map(
      (await tx.users.find({ _id: { $in: userIds } }, { projection: { email: 1, notificationPrefs: 1 } }).toArray()).map((u) => [u._id, u]),
    );

    let sent = 0;
    const emails: Pending[] = [];
    for (const m of members) {
      const cm = current.get(m._id) ?? null;
      const due = dues.get(m._id);
      const wanted = remindersDue({
        today,
        validUntil: cm?.validUntil ?? null,
        frozen: Boolean(cm?.frozenSince),
        duePaise: due?.due ?? 0,
        dueSince: due?.oldest ?? null,
      });
      if (wanted.length === 0) continue;
      const user = m.userId ? users.get(m.userId) : undefined;
      // Members who turned off "Membership and payments" get neither the in-app note nor the email.
      if (user?.notificationPrefs?.categories?.membership === false) continue;
      const to = user?.email ?? m.email ?? null;

      for (const r of wanted) {
        if (await tx.reminderLogs.findOne({ memberId: m._id, kind: r.kind, key: r.key }, { projection: { _id: 1 } })) continue;
        const msg = message(r.kind, { gymName: gym.name, validUntil: cm?.validUntil ?? null, today, duePaise: due?.due ?? 0, payOnline });
        const log = await tx.reminderLogs.insertOne({ memberId: m._id, kind: r.kind, key: r.key, emailed: false, sentAt: now });
        sent++;
        if (m.userId) {
          await notifyInGym(tx, gym._id, [
            { userId: m.userId, type: r.kind === "dues" ? "payment.dues" : "membership.reminder", title: msg.title, body: msg.body, link: payOnline ? "/me/pay" : "/me" },
          ]);
        }
        if (canEmail && to) {
          const firstName = m.fullName.split(" ")[0] ?? m.fullName;
          const button = { label: payOnline ? "Pay or renew in FITO" : "Open FITO", url: `${appUrl}${payOnline ? "/me/pay" : "/me"}` };
          emails.push({
            logId: log._id,
            to,
            subject: msg.title,
            html: emailLayout({ heading: msg.title, paragraphs: [`Hi ${firstName},`, msg.body], button, footer: `Sent by FITO for ${gym.name}.` }),
            text: `Hi ${firstName},\n\n${msg.title}\n${msg.body}\n\n${button.url}`,
          });
        }
      }
    }
    return { sent, emails };
  });
}

/**
 * The daily job: renewal and dues reminders for every gym that has them on.
 * Safe to run more than once a day; each reminder goes out once.
 */
export async function runDailyReminders(now = new Date()) {
  const gyms = await withoutTransaction({}, (tx) =>
    tx.gyms.find({}, { projection: { name: 1, timezone: 1, settings: 1, payouts: 1 } }).toArray(),
  );
  const summary = { gyms: 0, reminders: 0, emailed: 0, failedGyms: 0 };
  for (const gym of gyms) {
    if (gym.settings?.demo || gym.settings?.reminders === false) continue;
    try {
      const { sent, emails } = await remindGym(gym, now);
      summary.gyms++;
      summary.reminders += sent;
      for (const e of emails) {
        if (await sendEmail(e)) {
          summary.emailed++;
          await withoutTransaction({ gymId: gym._id }, (tx) => tx.reminderLogs.updateOne({ _id: e.logId }, { $set: { emailed: true } }));
        }
      }
    } catch (err) {
      summary.failedGyms++;
      logger.error("reminders_gym_failed", { gymId: gym._id, error: String(err) });
    }
  }
  logger.info("reminders_done", summary);
  return summary;
}
