import { z } from "zod";
import { withScope } from "@/server/db/scope";
import { route } from "@/server/http/route";
import { getNotificationPrefs, setNotificationPrefs } from "@/server/modules/notifications/service";
import { NOTIFICATION_CATEGORIES } from "@/shared/notifications";

const body = z.object({ categories: z.partialRecord(z.enum(NOTIFICATION_CATEGORIES), z.boolean()) });

export const GET = route({ auth: "user" }, async ({ session }) => withScope({ userId: session.user.id }, async (tx) => ({ categories: await getNotificationPrefs(tx, session.user.id) })));

export const POST = route({ auth: "user", body }, async ({ session, body }) =>
  withScope({ userId: session.user.id }, async (tx) => ({ categories: await setNotificationPrefs(tx, session.user.id, body.categories) })),
);
