import "server-only";
import type { GymContext } from "../../auth/context";
import type { Tx } from "../../db/scope";

export type SetupStatus = {
  profileComplete: boolean;
  plans: number;
  members: number;
  staff: number;
};

/** What a new gym still has to do; drives the dashboard checklist. */
export async function getSetupStatus(tx: Tx, ctx: GymContext): Promise<SetupStatus> {
  const gym = await tx.gyms.findOne({ _id: ctx.gym.id }, { projection: { phone: 1, addressLine: 1 } });
  return {
    profileComplete: Boolean(gym?.phone && gym?.addressLine),
    plans: await tx.membershipPlans.countDocuments({ isActive: true }),
    members: await tx.members.countDocuments({}),
    staff: await tx.gymStaff.countDocuments({ role: { $ne: "owner" } }),
  };
}
