import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page";
import { partnerInbox } from "@/server/modules/business/service";
import { ENQUIRY_STATUS_LABELS } from "@/shared/schemas/business";
import { requireMyBusiness } from "../data";
import { EnquiryInbox } from "./enquiry-inbox";

export const metadata: Metadata = { title: "Enquiries" };

const FILTERS = ["new", "responded", "booked", "closed", "cancelled"] as const;

export default async function PartnerEnquiriesPage({ searchParams }: { searchParams: Promise<{ status?: string; open?: string }> }) {
  const { session, business } = await requireMyBusiness();
  const sp = await searchParams;
  const status = FILTERS.find((f) => f === sp.status);
  const rows = await partnerInbox(session, status);
  return (
    <div>
      <PageHeader title="Enquiries" description="Members share only the contact and health details they chose. Use them only to arrange the service they asked about." />
      <EnquiryInbox
        canReply={business.status === "verified"}
        status={status ?? null}
        filters={FILTERS.map((f) => ({ key: f, label: ENQUIRY_STATUS_LABELS[f] }))}
        openId={sp.open ?? null}
        enquiries={rows.map((e) => ({
          id: e._id,
          userName: e.userName,
          serviceTitle: e.serviceTitle,
          message: e.message,
          preferredTime: e.preferredTime,
          contactPhone: e.contactPhone,
          contactEmail: e.contactEmail,
          healthNotes: e.healthConsent ? (e.healthNotes ?? null) : null,
          status: e.status,
          thread: e.thread.map((t) => ({ from: t.from, text: t.text, at: t.at.toISOString() })),
          createdAt: e.createdAt.toISOString(),
        }))}
      />
    </div>
  );
}
