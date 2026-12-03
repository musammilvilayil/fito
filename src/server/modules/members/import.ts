import "server-only";
import { addDays, addMonths, maxDate } from "@/shared/dates";
import { periodEnd } from "@/shared/membership";
import { rupeesToPaise } from "@/shared/money";
import { importRowSchema } from "@/shared/schemas/member";
import { randomToken } from "../../auth/crypto";
import { requirePermission, type GymContext } from "../../auth/context";
import type { Tx } from "../../db/scope";
import type { MemberDoc } from "../../db/types";
import { audit } from "../audit";
import { localDateOf } from "../payments/service";
import { gymToday, memberDefaults, newMemberCode } from "./service";

export type ImportRowResult = {
  row: number;
  status: "ready" | "duplicate" | "error";
  fullName: string;
  phone: string | null;
  errors: string[];
  warnings: string[];
  membership: { planName: string; startDate: string; endDate: string; amountPaise: number } | null;
};

export type ImportSummary = {
  dryRun: boolean;
  total: number;
  ready: number;
  duplicates: number;
  errors: number;
  created: number;
  membershipsCreated: number;
  rows: ImportRowResult[];
};

/**
 * Imports members from spreadsheet rows (already mapped to FITO's columns).
 * A dry run validates every row and reports problems without saving.
 * Members whose phone already exists in the gym are skipped, not updated.
 * Rows with a membership end date also get their current membership, and an
 * "imported" payment dated on the membership start when an amount is given.
 */
export async function importMembers(
  tx: Tx,
  ctx: GymContext,
  rows: Record<string, unknown>[],
  dryRun: boolean,
): Promise<ImportSummary> {
  requirePermission(ctx, "members.manage");
  const today = gymToday(ctx);

  const plans = (
    await tx.membershipPlans.find({}, { projection: { name: 1, durationUnit: 1, durationValue: 1 } }).toArray()
  ).map((p) => ({ id: p._id, name: p.name, unit: p.durationUnit, value: p.durationValue }));
  const planByName = new Map(plans.map((p) => [p.name.trim().toLowerCase(), p]));

  const existingPhones = new Set(
    (await tx.members.find({ phone: { $type: "string" } }, { projection: { phone: 1 } }).toArray()).map((r) => r.phone as string),
  );
  const seenInFile = new Map<string, number>();

  const results: ImportRowResult[] = rows.map((raw, index) => {
    const rowNumber = index + 2; // +1 for header, +1 for 1-based rows
    const strings = Object.fromEntries(
      Object.entries(raw).map(([k, v]) => [k, v === null || v === undefined ? null : String(v).trim()]),
    );
    const parsed = importRowSchema.safeParse(strings);
    const fullName = String(strings.fullName ?? "").trim();
    if (!parsed.success) {
      return {
        row: rowNumber,
        status: "error",
        fullName,
        phone: null,
        errors: [...new Set(parsed.error.issues.map((i) => i.message))],
        warnings: [],
        membership: null,
      };
    }
    const r = parsed.data;
    const errors: string[] = [];
    const warnings: string[] = [];
    let status: ImportRowResult["status"] = "ready";

    if (r.phone) {
      if (existingPhones.has(r.phone)) status = "duplicate";
      const firstRow = seenInFile.get(r.phone);
      if (firstRow) errors.push(`Same phone number as row ${firstRow}`);
      else seenInFile.set(r.phone, rowNumber);
    } else {
      warnings.push("No phone number: they can't receive an invite or WhatsApp reminders");
    }

    let membership: ImportRowResult["membership"] = null;
    const plan = r.planName ? planByName.get(r.planName.toLowerCase()) : undefined;
    if (r.planName && !plan) warnings.push(`Plan "${r.planName}" isn't set up in FITO; kept as text`);
    let start = r.membershipStart;
    let end = r.membershipEnd;
    if (!end && start && plan) end = periodEnd(start, plan.unit, plan.value);
    if (end) {
      if (!start) {
        start = plan
          ? plan.unit === "months"
            ? addMonths(addDays(end, 1), -plan.value)
            : addDays(end, 1 - plan.value)
          : r.joinedOn ?? addDays(end, -29);
      }
      if (end < start) errors.push("Membership end is before its start");
      const amount = r.amountPaid ? rupeesToPaise(r.amountPaid) : 0;
      if (amount === null) errors.push(`Amount paid "${r.amountPaid}" isn't a number`);
      membership = { planName: plan?.name ?? r.planName ?? "Imported membership", startDate: start, endDate: end, amountPaise: amount ?? 0 };
    } else if (r.planName || r.membershipStart) {
      warnings.push("No membership end date, so no membership was added");
    }

    if (errors.length > 0) status = "error";
    return { row: rowNumber, status, fullName: r.fullName, phone: r.phone, errors, warnings, membership };
  });

  let created = 0;
  let membershipsCreated = 0;
  if (!dryRun) {
    for (let i = 0; i < results.length; i++) {
      const result = results[i]!;
      if (result.status !== "ready") continue;
      const r = importRowSchema.parse(
        Object.fromEntries(Object.entries(rows[i]!).map(([k, v]) => [k, v === null || v === undefined ? null : String(v).trim()])),
      );
      const now = new Date();
      const member = await tx.members.insertOne({
        ...memberDefaults(now),
        memberCode: await newMemberCode(tx, ctx.gym.id),
        fullName: r.fullName,
        phone: r.phone ?? null,
        email: r.email ?? null,
        gender: (r.gender ?? null) as MemberDoc["gender"],
        dateOfBirth: r.dateOfBirth ?? null,
        joinedOn: r.joinedOn ?? result.membership?.startDate ?? today,
        notes: r.notes ?? null,
        qrToken: randomToken(18),
      });
      created++;
      const m = result.membership;
      if (m) {
        const plan = planByName.get(m.planName.toLowerCase());
        const ms = await tx.memberships.insertOne({
          memberId: member._id,
          planId: plan?.id ?? null,
          planName: m.planName,
          durationUnit: plan?.unit ?? "days",
          durationValue: plan?.value ?? Math.max(1, Math.round((Date.parse(m.endDate) - Date.parse(m.startDate)) / 86_400_000) + 1),
          kind: "new",
          startDate: m.startDate,
          endDate: m.endDate,
          pricePaise: m.amountPaise,
          admissionFeePaise: 0,
          discountPaise: 0,
          totalPaise: m.amountPaise,
          discountNote: null,
          state: "active",
          frozenSince: null,
          totalFrozenDays: 0,
          renewedFromId: null,
          cancelledAt: null,
          cancelReason: null,
          createdByUserId: ctx.user.id,
          createdAt: now,
          updatedAt: now,
        });
        membershipsCreated++;
        if (m.amountPaise > 0) {
          const paidAt = new Date(`${maxDate(m.startDate, "2000-01-01")}T06:00:00Z`);
          await tx.payments.insertOne({
            memberId: member._id,
            membershipId: ms._id,
            refundOfId: null,
            kind: "payment",
            amountPaise: m.amountPaise,
            method: "other",
            status: "completed",
            paidAt,
            paidOn: localDateOf(paidAt, ctx.gym.timezone),
            reference: null,
            notes: "Imported from previous records",
            receiptNumber: null,
            gateway: null,
            gatewayPaymentId: null,
            voidReason: null,
            voidedAt: null,
            voidedByUserId: null,
            recordedByUserId: ctx.user.id,
            createdAt: now,
          });
        }
      }
    }
    await audit(tx, ctx, "member.import", "member", null, { created, membershipsCreated });
  }

  return {
    dryRun,
    total: results.length,
    ready: results.filter((r) => r.status === "ready").length,
    duplicates: results.filter((r) => r.status === "duplicate").length,
    errors: results.filter((r) => r.status === "error").length,
    created,
    membershipsCreated,
    rows: results,
  };
}
