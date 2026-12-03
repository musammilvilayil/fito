import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { requireBusinessSession } from "@/server/auth/page";
import { myBusiness } from "@/server/modules/business/service";

/** The signed-in person's business profile (memoised per request), or null before onboarding. */
export const getMyBusiness = cache(async () => myBusiness(await requireBusinessSession()));

/** Pages that need a business profile send people without one to onboarding. */
export async function requireMyBusiness() {
  const session = await requireBusinessSession();
  const data = await getMyBusiness();
  if (!data) redirect("/partner");
  return { session, ...data };
}
