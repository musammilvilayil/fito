import { route } from "@/server/http/route";
import { platformPayouts } from "@/server/modules/payments/online";

export const GET = route({ auth: "user" }, async ({ session }) => platformPayouts(session));
