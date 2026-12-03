import { switchPinSchema } from "@/shared/schemas/auth";
import { setSwitchPin } from "@/server/auth/device-accounts";
import { route } from "@/server/http/route";

/** Sets (or clears, with `pin: null`) the PIN others need to switch into this account on this device. */
export const POST = route({ auth: "user", body: switchPinSchema }, async ({ session, body }) => setSwitchPin(session, body.pin, body.currentPassword));
