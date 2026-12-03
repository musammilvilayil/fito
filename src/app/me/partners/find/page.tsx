import type { Metadata } from "next";
import { PARTNER_TABS } from "@/components/partners/tabs";
import { LinkTabs } from "@/components/ui/tabs";
import { inGym } from "@/server/auth/context";
import { requireMemberContext } from "@/server/auth/page";
import { getPartnerPrefs, listBlocked } from "@/server/modules/partners/service";
import { PartnerFinder } from "./partner-finder";

export const metadata: Metadata = { title: "Find workout partners" };

export default async function FindPartnersPage() {
  const ctx = await requireMemberContext();
  const [prefs, blocked] = await inGym(ctx, async (tx) => [await getPartnerPrefs(tx, ctx), await listBlocked(tx, ctx)] as const);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight">Workout partners</h1>
        <p className="mt-1 text-sm text-ink-muted">Members of {ctx.gym.name} who are open to training together.</p>
      </div>
      <LinkTabs tabs={PARTNER_TABS} className="mb-0" />
      <PartnerFinder prefs={prefs} blocked={blocked.map((b) => ({ memberId: b.memberId, name: b.name }))} />
    </div>
  );
}
