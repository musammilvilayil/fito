import { beforeEach, describe, expect, it } from "vitest";
import { inGym } from "@/server/auth/context";
import { AppError } from "@/server/errors";
import { createMember, gymToday } from "@/server/modules/members/service";
import { recordOpeningPayment } from "@/server/modules/memberships/opening";
import { listMemberMemberships, listMemberPayments } from "@/server/modules/memberships/service";
import { createPlan } from "@/server/modules/plans/service";
import { addDays } from "@/shared/dates";
import { openingPaymentSchema } from "@/shared/schemas/billing";
import { newGym, resetDb, uniquePhone } from "../support/db";

const status = (e: unknown) => (e instanceof AppError ? e.status : String(e));

describe("first-time 'already paid by hand'", () => {
  beforeEach(resetDb);

  it("starts the membership on the paid date and books the payment then, once only", async () => {
    const { ctx } = await newGym("Opening Gym");
    const plan = await inGym(ctx, (tx) =>
      createPlan(tx, ctx, { name: "Monthly", description: null, durationUnit: "months", durationValue: 1, price: 50000, admissionFee: 0, isActive: true }),
    );
    const m = await inGym(ctx, (tx) => createMember(tx, ctx, { fullName: "Ravi K", phone: uniquePhone(), email: null } as never));
    const paidOn = addDays(gymToday(ctx), -10);
    const input = openingPaymentSchema.parse({ planId: plan.id, paidOn, amount: "500", method: "cash" });

    await inGym(ctx, (tx) => recordOpeningPayment(tx, ctx, m!.id, input));
    const [ms, pays] = await inGym(ctx, async (tx) => [await listMemberMemberships(tx, ctx, m!.id), await listMemberPayments(tx, ctx, m!.id)] as const);
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ startDate: paidOn, outstandingPaise: 0 });
    expect(pays[0]).toMatchObject({ amountPaise: 50000, method: "cash" });
    expect(pays[0]!.paidAt.getTime()).toBeLessThan(Date.now() - 9 * 86400_000);

    // Only the first time.
    expect(status(await inGym(ctx, (tx) => recordOpeningPayment(tx, ctx, m!.id, input)).catch((e) => e))).toBe(409);
  });

  it("refuses a future date and amounts above the plan", async () => {
    const { ctx } = await newGym("Opening Gym 2");
    const plan = await inGym(ctx, (tx) =>
      createPlan(tx, ctx, { name: "Monthly", description: null, durationUnit: "months", durationValue: 1, price: 50000, admissionFee: 0, isActive: true }),
    );
    const m = await inGym(ctx, (tx) => createMember(tx, ctx, { fullName: "Anu K", phone: uniquePhone(), email: null } as never));
    const future = openingPaymentSchema.parse({ planId: plan.id, paidOn: addDays(gymToday(ctx), 2), amount: "500", method: "cash" });
    expect(status(await inGym(ctx, (tx) => recordOpeningPayment(tx, ctx, m!.id, future)).catch((e) => e))).toBe(400);
    const tooMuch = openingPaymentSchema.parse({ planId: plan.id, paidOn: gymToday(ctx), amount: "900", method: "upi" });
    expect(status(await inGym(ctx, (tx) => recordOpeningPayment(tx, ctx, m!.id, tooMuch)).catch((e) => e))).toBe(400);
  });
});
