import { z } from "zod";

export const BUSINESS_CATEGORIES = ["nutritionist", "physiotherapist", "coach", "equipment", "wellness"] as const;
export type BusinessCategoryKey = (typeof BUSINESS_CATEGORIES)[number];
export const BUSINESS_CATEGORY_LABELS: Record<BusinessCategoryKey, string> = {
  nutritionist: "Nutritionists & dietitians",
  physiotherapist: "Physiotherapists",
  coach: "Specialist coaches",
  equipment: "Equipment & maintenance",
  wellness: "Wellness services",
};

export const BUSINESS_STATUS_LABELS = {
  draft: "Draft",
  pending_review: "In review",
  verified: "Verified",
  rejected: "Changes needed",
  suspended: "Suspended",
} as const;

export const ENQUIRY_STATUS_LABELS = { new: "New", responded: "Replied", booked: "Booked", closed: "Closed", cancelled: "Cancelled" } as const;

/** Shown wherever members contact a provider: FITO doesn't take payment or guarantee outcomes. */
export const BUSINESS_DISCLOSURE =
  "Verified means FITO checked this provider's identity and the registration details they gave us. It isn't a guarantee of results. You arrange and pay for services directly with the provider; FITO doesn't collect payment or commission.";

const text = (max: number, label: string) => z.string().trim().min(1, `Enter ${label}`).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => v || null);

export const businessProfileSchema = z.object({
  businessName: text(100, "the business name"),
  category: z.enum(BUSINESS_CATEGORIES),
  description: z.string().trim().min(30, "Describe what you offer (at least 30 characters)").max(1500),
  city: text(80, "your city"),
  serviceArea: optionalText(160),
  phone: optionalText(20),
  email: z
    .string()
    .trim()
    .max(160)
    .optional()
    .nullable()
    .transform((v) => v || null)
    .refine((v) => !v || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Enter a valid email"),
  website: z
    .string()
    .trim()
    .max(200)
    .optional()
    .nullable()
    .transform((v) => v || null)
    .refine((v) => !v || /^https?:\/\/\S+\.\S+/.test(v), "Use a full web address starting with https://"),
  credentials: optionalText(500),
});

export const businessServiceSchema = z
  .object({
    title: text(100, "a service name"),
    description: z.string().trim().max(800).default(""),
    priceType: z.enum(["fixed", "from", "enquiry"]),
    /** Rupees from forms; stored in paise. */
    price: z.coerce.number().min(0).max(1_000_000).nullable().optional(),
    durationMinutes: z.coerce.number().int().min(5).max(600).nullable().optional(),
    mode: z.enum(["in_person", "online", "both"]),
    isActive: z.boolean().default(true),
  })
  .refine((v) => v.priceType === "enquiry" || (v.price !== null && v.price !== undefined), { message: "Enter a price, or choose Price on enquiry", path: ["price"] });

export const verificationSubmitSchema = z.object({
  documents: z
    .array(z.object({ label: text(80, "what the document is"), reference: text(200, "the registration number or link") }))
    .min(1, "Add at least one registration or licence")
    .max(5),
  confirm: z.literal(true, { message: "Confirm the details are accurate" }),
});

export const verificationDecisionSchema = z
  .object({ action: z.enum(["verify", "reject", "suspend", "reinstate"]), note: optionalText(500) })
  .refine((v) => v.action === "verify" || v.action === "reinstate" || Boolean(v.note), { message: "Add a note for the provider", path: ["note"] });

export const partnerSearchSchema = z.object({
  category: z.enum(BUSINESS_CATEGORIES).optional(),
  q: z.string().trim().max(80).optional(),
});

export const enquirySchema = z
  .object({
    serviceId: z.string().min(1).optional().nullable(),
    message: z.string().trim().min(10, "Tell them a little about what you need").max(1000),
    preferredTime: optionalText(120),
    sharePhone: z.boolean().default(true),
    shareEmail: z.boolean().default(false),
    healthNotes: optionalText(1000),
    healthConsent: z.boolean().default(false),
  })
  .refine((v) => !v.healthNotes || v.healthConsent, { message: "Tick the box to share these health notes, or remove them", path: ["healthConsent"] });

export const enquiryReplySchema = z.object({ text: z.string().trim().min(1, "Write a reply").max(1000) });
export const enquiryStatusSchema = z.object({ status: z.enum(["booked", "closed"]) });
export const reviewSchema = z.object({ rating: z.coerce.number().int().min(1).max(5), text: optionalText(800) });
export const reviewModerationSchema = z.object({ status: z.enum(["published", "hidden"]) });
