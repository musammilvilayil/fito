import { z } from "zod";
import { inGym } from "@/server/auth/context";
import { route } from "@/server/http/route";
import { removeAnnouncement, setAnnouncementPinned } from "@/server/modules/announcements/service";

export const PATCH = route({ auth: "gym", permission: "announcements.manage", body: z.object({ pinned: z.boolean() }) }, async ({ ctx, body, params }) =>
  inGym(ctx, (tx) => setAnnouncementPinned(tx, ctx, params.id!, body.pinned)),
);

export const DELETE = route({ auth: "gym", permission: "announcements.manage" }, async ({ ctx, params }) => inGym(ctx, (tx) => removeAnnouncement(tx, ctx, params.id!)));
