/** Notification categories people can turn on or off (account notices always arrive). */
export const NOTIFICATION_CATEGORIES = ["account", "membership", "workouts", "partners", "announcements", "gym", "business"] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, { label: string; description: string }> = {
  account: { label: "Account and security", description: "Transfers, sign-in and account changes. Always on." },
  membership: { label: "Membership and payments", description: "Renewals, dues and receipts." },
  workouts: { label: "Workouts and coaching", description: "New plans, trainer updates and nutrition guidance." },
  partners: { label: "Workout partners", description: "Invites, sessions and cheers from partners." },
  announcements: { label: "Gym announcements", description: "Holiday notices and news from your gym." },
  gym: { label: "Gym operations", description: "Crowd alerts, equipment reports and new sign-ups (staff)." },
  business: { label: "Business partners", description: "Replies to your enquiries, and enquiries for partners." },
};

/** Maps a notification type ("plan.approved") to the category people control. */
export function notificationCategory(type: string): NotificationCategory {
  const prefix = type.split(".")[0];
  switch (prefix) {
    case "transfer":
    case "account":
      return "account";
    case "membership":
    case "payment":
      return "membership";
    case "plan":
    case "class":
    case "trainer":
    case "nutrition":
      return "workouts";
    case "partner":
      return "partners";
    case "announcement":
      return "announcements";
    case "enquiry":
    case "business":
      return "business";
    default:
      return "gym";
  }
}
