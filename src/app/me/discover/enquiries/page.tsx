import type { Metadata } from "next";
import { LinkTabs } from "@/components/ui/tabs";
import { getSession, requireMemberContext } from "@/server/auth/page";
import { myEnquiries } from "@/server/modules/business/service";
import { DISCOVER_TABS } from "../tabs";
import { MyEnquiries } from "./my-enquiries";

export const metadata: Metadata = { title: "My enquiries" };

export default async function MyEnquiriesPage() {
  await requireMemberContext();
  const session = (await getSession())!;
  const rows = await myEnquiries(session);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight">Discover</h1>
        <p className="mt-1 text-sm text-ink-muted">Your conversations with providers. Arrange times and payment with them directly.</p>
      </div>
      <LinkTabs tabs={DISCOVER_TABS} className="mb-0" />
      <MyEnquiries
        enquiries={rows.map((e) => ({
          id: e._id,
          partnerId: e.partnerId,
          partnerName: e.partnerName,
          serviceTitle: e.serviceTitle,
          message: e.message,
          sharedPhone: Boolean(e.contactPhone),
          sharedEmail: Boolean(e.contactEmail),
          sharedHealth: e.healthConsent,
          status: e.status,
          thread: e.thread.map((t) => ({ from: t.from, text: t.text, at: t.at.toISOString() })),
          createdAt: e.createdAt.toISOString(),
          myName: e.userName,
        }))}
      />
    </div>
  );
}
