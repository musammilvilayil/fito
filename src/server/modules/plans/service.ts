import "server-only";
import type { z } from "zod";
import type { planSchema } from "@/shared/schemas/billing";
import { requirePermission, type GymContext } from "../../auth/context";
import { withId, type Tx } from "../../db/scope";
import type { MembershipPlanDoc } from "../../db/types";
import { conflict, forbidden, notFound, uniqueViolation } from "../../errors";
import { audit } from "../audit";
import { gymToday } from "../members/service";

export type Plan = Omit<MembershipPlanDoc, "_id" | "nameKey"> & { id: string; activeMemberships: number };

function toPlan(p: MembershipPlanDoc, activeMemberships = 0): Plan {
  const { nameKey: _nameKey, ...rest } = withId(p);
  return { ...rest, activeMemberships };
}

export async function listPlans(tx: Tx, ctx: GymContext, opts: { includeInactive?: boolean } = {}): Promise<Plan[]> {
  if (!ctx.permissions.has("plans.manage") && !ctx.permissions.has("memberships.manage")) throw forbidden();
  const plans = await tx.membershipPlans.find(opts.includeInactive ? {} : { isActive: true }).toArray();
  const today = gymToday(ctx);
  const counts = await tx.memberships
    .aggregate<{ _id: string; n: number }>([
      { $match: { state: "active", endDate: { $gte: today }, planId: { $in: plans.map((p) => p._id) } } },
      { $group: { _id: "$planId", n: { $sum: 1 } } },
    ])
    .toArray();
  const byPlan = new Map(counts.map((c) => [c._id, c.n]));
  const unitRank = (u: string) => (u === "days" ? 0 : 1);
  return plans
    .sort(
      (a, b) =>
        Number(b.isActive) - Number(a.isActive) ||
        a.sortOrder - b.sortOrder ||
        unitRank(a.durationUnit) - unitRank(b.durationUnit) ||
        a.durationValue - b.durationValue,
    )
    .map((p) => toPlan(p, byPlan.get(p._id) ?? 0));
}

export async function getPlan(tx: Tx, ctx: GymContext, planId: string) {
  const plan = await tx.membershipPlans.byId(planId);
  if (!plan) throw notFound("Plan not found.");
  return toPlan(plan);
}

function nameConflict(err: unknown): never {
  if (uniqueViolation(err) === "membership_plans_gym_name_key") {
    throw conflict("You already have a plan with this name.", { fieldErrors: { name: "Name already used" } });
  }
  throw err;
}

export async function createPlan(tx: Tx, ctx: GymContext, input: z.output<typeof planSchema>) {
  requirePermission(ctx, "plans.manage");
  try {
    const now = new Date();
    const plan = await tx.membershipPlans.insertOne({
      name: input.name,
      nameKey: input.name.trim().toLowerCase(),
      description: input.description ?? null,
      durationUnit: input.durationUnit,
      durationValue: input.durationValue,
      pricePaise: input.price,
      admissionFeePaise: input.admissionFee,
      isActive: input.isActive,
      sortOrder: 0,
      createdAt: now,
      updatedAt: now,
    });
    await audit(tx, ctx, "plan.create", "membership_plan", plan._id, { price: input.price });
    return toPlan(plan);
  } catch (err) {
    nameConflict(err);
  }
}

/**
 * Edits apply to future sales only: existing memberships keep the plan name,
 * duration and price they were sold with.
 */
export async function updatePlan(tx: Tx, ctx: GymContext, planId: string, input: z.output<typeof planSchema>) {
  requirePermission(ctx, "plans.manage");
  await getPlan(tx, ctx, planId);
  try {
    const plan = await tx.membershipPlans.findOneAndUpdate(
      { _id: planId },
      {
        $set: {
          name: input.name,
          nameKey: input.name.trim().toLowerCase(),
          description: input.description ?? null,
          durationUnit: input.durationUnit,
          durationValue: input.durationValue,
          pricePaise: input.price,
          admissionFeePaise: input.admissionFee,
          isActive: input.isActive,
          updatedAt: new Date(),
        },
      },
    );
    await audit(tx, ctx, "plan.update", "membership_plan", planId, { price: input.price, isActive: input.isActive });
    return toPlan(plan!);
  } catch (err) {
    nameConflict(err);
  }
}
