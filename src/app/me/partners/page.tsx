import type { Metadata } from "next";
import { PARTNER_TABS } from "@/components/partners/tabs";
import { LinkTabs } from "@/components/ui/tabs";
import { inGym } from "@/server/auth/context";
import { requireMemberContext } from "@/server/auth/page";
import { myPartners, partnerFeed } from "@/server/modules/partners/service";
import { PartnerHub } from "./partner-hub";

export const metadata: Metadata = { title: "Workout partners" };

export default async function PartnersPage() {
  const ctx = await requireMemberContext();
  const [links, feed] = await inGym(ctx, async (tx) => [await myPartners(tx, ctx), await partnerFeed(tx, ctx)] as const);
  const iso = (d: Date) => d.toISOString();
  const shape = (l: (typeof links.partners)[number]) => ({
    ...l,
    createdAt: iso(l.createdAt),
    window: l.window ? { startsAt: iso(l.window.startsAt), endsAt: iso(l.window.endsAt) } : null,
  });
  return (
    <div className="space-y-5">
      <div>
        <div className="eyebrow mb-3">Train together</div>
        <h1 className="font-display text-[32px] font-bold leading-[1.02] tracking-[-0.04em] sm:text-[38px]">Workout partners</h1>
        <p className="mt-1 text-sm text-ink-muted">Train with people from your gym. You decide what each partner sees, and your records stay your own.</p>
      </div>
      <LinkTabs tabs={PARTNER_TABS} className="mb-5 mt-1" />
      <PartnerHub
        partners={links.partners.map(shape)}
        sessions={links.sessions.map(shape)}
        liveSessionIds={links.liveSessionIds}
        incoming={links.incoming.map(shape)}
        outgoing={links.outgoing.map(shape)}
        feed={feed.items}
        statuses={feed.statuses}
        cheers={feed.cheers.map((c) => ({ ...c, at: iso(c.at) }))}
      />
    </div>
  );
}
