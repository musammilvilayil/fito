import { z } from "zod";
import { EQUIPMENT_OPTIONS } from "./gym";
import { optionalText } from "./common";

const quantity = z.coerce.number({ error: "Enter a number" }).int("Whole numbers only").min(1, "At least 1").max(999, "At most 999");

/** Add from the catalogue (catalogKey) or a custom item (name + category). */
export const equipmentAddSchema = z
  .object({
    catalogKey: z.string().trim().max(60).optional().nullable(),
    name: z.string().trim().max(80).optional().nullable(),
    category: z.enum(EQUIPMENT_OPTIONS).optional().nullable(),
    quantity: quantity.default(1),
    notes: optionalText(200),
  })
  .refine((v) => v.catalogKey || (v.name && v.name.length >= 2), { message: "Enter the equipment name", path: ["name"] })
  .refine((v) => v.catalogKey || v.category, { message: "Choose what it counts as", path: ["category"] });
export type EquipmentAddInput = z.input<typeof equipmentAddSchema>;

export const equipmentUpdateSchema = z.object({ quantity, notes: optionalText(200) });

export const equipmentStatusSchema = z
  .object({
    status: z.enum(["available", "out_of_service"]),
    reason: optionalText(200),
  })
  .refine((v) => v.status === "available" || v.reason, { message: "Say why it is out of service", path: ["reason"] });

export const equipmentMaintenanceSchema = z.object({
  typicalUseMinutes: z.coerce.number().int().min(1).max(120).default(10),
  lastServicedOn: z.iso.date().optional().nullable().transform((v) => v || null),
  nextServiceDue: z.iso.date().optional().nullable().transform((v) => v || null),
});

/** A member or staff member reports a fault. */
export const equipmentReportSchema = z.object({
  equipmentId: z.uuid(),
  description: z.string().trim().min(5, "Describe the problem in a few words").max(500),
});

export const equipmentReportUpdateSchema = z.object({
  status: z.enum(["open", "in_progress", "resolved"]),
  resolution: optionalText(500),
});
