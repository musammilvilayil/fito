import { z } from "zod";
import { optionalIsoDate } from "./common";

export const ANNOUNCEMENT_AUDIENCES = ["everyone", "members", "staff"] as const;
export const AUDIENCE_LABELS: Record<(typeof ANNOUNCEMENT_AUDIENCES)[number], string> = {
  everyone: "Everyone",
  members: "Members only",
  staff: "Staff only",
};

export const announcementSchema = z.object({
  title: z.string().trim().min(3, "Add a short title").max(100),
  body: z.string().trim().min(3, "Write the announcement").max(1000),
  audience: z.enum(ANNOUNCEMENT_AUDIENCES).default("everyone"),
  pinned: z.boolean().default(false),
  /** Last day it shows (gym-local), or empty for until removed. */
  showUntil: optionalIsoDate,
  /** Also send it as a notification. */
  notify: z.boolean().default(true),
});
export type AnnouncementInput = z.input<typeof announcementSchema>;
