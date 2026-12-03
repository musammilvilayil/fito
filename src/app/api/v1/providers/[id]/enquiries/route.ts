import { enquirySchema } from "@/shared/schemas/business";
import { route } from "@/server/http/route";
import { createEnquiry } from "@/server/modules/business/service";

/** Sends an enquiry, sharing only the contact details (and health notes) the person chose. */
export const POST = route({ auth: "user", body: enquirySchema }, async ({ session, body, params }) => createEnquiry(session, params.id!, body));
