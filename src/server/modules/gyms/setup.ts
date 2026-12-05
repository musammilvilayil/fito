import "server-only";
import type { GymContext } from "../../auth/context";
import type { Tx } from "../../db/scope";

export type SetupStatus = {
  profileComplete: boolean;
  plans: number;
  equipment: number;
  members: number;
  /** Members whose FITO app is linked (invite accepted, QR scanned or joined). */
  linkedMembers: number;
  staff: number;
  /** Online payments: null (not asked), requested, active or paused. */
  payouts: "requested" | "active" | "paused" | null;
};

/** What a new gym still has to do; drives the dashboard checklist. */
export async function getSetupStatus(tx: Tx, ctx: GymContext): Promise<SetupStatus> {
  const gym = await tx.gyms.findOne({ _id: ctx.gym.id }, { projection: { phone: 1, addressLine: 1, payouts: 1 } });
  return {
    profileComplete: Boolean(gym?.phone && gym?.addressLine),
    plans: await tx.membershipPlans.countDocuments({ isActive: true }),
    equipment: await tx.gymEquipment.countDocuments({}),
    members: await tx.members.countDocuments({}),
    linkedMembers: await tx.members.countDocuments({ userId: { $type: "string" } }),
    staff: await tx.gymStaff.countDocuments({ role: { $ne: "owner" } }),
    payouts: gym?.payouts?.status ?? null,
  };
}
