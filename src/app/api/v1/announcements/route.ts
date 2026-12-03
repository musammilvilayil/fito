import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { createAnnouncement, listAnnouncements } from "@/server/modules/announcements/service";
import { announcementSchema } from "@/shared/schemas/announcement";

export const GET = route({ auth: "gym" }, async ({ ctx }) => inGym(ctx, async (tx) => ({ announcements: await listAnnouncements(tx, ctx) })));

export const POST = route({ auth: "gym", permission: "announcements.manage", body: announcementSchema }, async ({ ctx, body }) =>
  inGym(ctx, (tx) => createAnnouncement(tx, ctx, body)),
);
