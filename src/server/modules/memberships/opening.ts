import "server-only";
import type { z } from "zod";
import { addDays } from "@/shared/dates";
import type { openingPaymentSchema } from "@/shared/schemas/billing";
import { requirePermission, type GymContext } from "../../auth/context";
import type { Tx } from "../../db/scope";
import { badRequest, conflict } from "../../errors";
import { audit } from "../audit";
import { getMember, gymToday } from "../members/service";
import { insertPayment } from "../payments/service";
import { getPlan } from "../plans/service";
import { createMembership } from "./service";

/**
 * When a gym moves its existing members onto FITO, some have already paid
 * this period by hand. The owner enters the date they paid, once: the
 * membership starts that day and the payment is booked on that date, so
 * the next due date is right and the member isn't asked to pay again.
 *
 * Only for a member with nothing on record yet; after that, renewals and
 * payments go through the normal flow (and its date checks).
 */
export async function recordOpeningPayment(tx: Tx, ctx: GymContext, memberId: string, input: z.output<typeof openingPaymentSchema>) {
  requirePermission(ctx, "memberships.manage");
  requirePermission(ctx, "payments.record");
  const member = await getMember(tx, ctx, memberId);
  if ((await tx.memberships.exists({ memberId: member.id })) || (await tx.payments.exists({ memberId: member.id }))) {
    throw conflict("This member already has a membership or payment in FITO. The paid date can only be set the first time.");
  }
  const today = gymToday(ctx);
  if (input.paidOn > today) throw badRequest("The paid date can't be in the future.", { fieldErrors: { paidOn: "Future date" } });
  if (input.paidOn < addDays(today, -366)) throw badRequest("The paid date must be within the last year.", { fieldErrors: { paidOn: "Too long ago" } });
  const plan = await getPlan(tx, ctx, input.planId);
  if (input.amount > plan.pricePaise + plan.admissionFeePaise) {
    throw badRequest("That's more than the plan costs.", { fieldErrors: { amount: "More than the plan" } });
  }

  const { membership } = await createMembership(tx, ctx, {
    memberId: member.id,
    planId: plan.id,
    startDate: input.paidOn,
    chargeAdmission: false,
    discountType: "amount",
    discountValue: null,
    discountNote: null,
    payNow: false,
  } as never);
  // What they actually paid is the price on record; a lower amount stays as dues.
  let payment = null;
  if (input.amount > 0) {
    payment = await insertPayment(tx, ctx, {
      memberId: member.id,
      membershipId: membership.id,
      amountPaise: input.amount,
      method: input.method,
      reference: input.reference ?? null,
      notes: "Paid at the desk before joining FITO.",
      paidOn: input.paidOn,
    });
  }
  await audit(tx, ctx, "membership.opening", "membership", membership.id, { paidOn: input.paidOn, amount: input.amount, method: input.method });
  return { membership, payment };
}
