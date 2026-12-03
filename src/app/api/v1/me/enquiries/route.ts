import { route } from "@/server/http/route";
import { myEnquiries } from "@/server/modules/business/service";

export const GET = route({ auth: "user" }, async ({ session }) => ({ enquiries: await myEnquiries(session) }));
