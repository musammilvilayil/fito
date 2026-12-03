import type { BadgeTone } from "@/components/ui/badge";
import type { BUSINESS_STATUS_LABELS, ENQUIRY_STATUS_LABELS } from "@/shared/schemas/business";

export const BUSINESS_STATUS_TONES: Record<keyof typeof BUSINESS_STATUS_LABELS, BadgeTone> = {
  draft: "neutral",
  pending_review: "info",
  verified: "success",
  rejected: "warning",
  suspended: "danger",
};

export const ENQUIRY_STATUS_TONES: Record<keyof typeof ENQUIRY_STATUS_LABELS, BadgeTone> = {
  new: "lime",
  responded: "info",
  booked: "success",
  closed: "neutral",
  cancelled: "neutral",
};

export const SERVICE_MODE_LABELS = { in_person: "In person", online: "Online", both: "In person or online" } as const;

/** "₹800", "From ₹800" or "Price on enquiry". */
export function servicePrice(priceType: "fixed" | "from" | "enquiry", pricePaise: number | null, format: (paise: number) => string) {
  if (priceType === "enquiry" || pricePaise === null) return "Price on enquiry";
  return priceType === "from" ? `From ${format(pricePaise)}` : format(pricePaise);
}
