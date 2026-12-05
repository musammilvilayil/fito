import type { Metadata } from "next";
import { BUSINESS_STATUS_TONES } from "@/components/business/status";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page";
import { BUSINESS_STATUS_LABELS } from "@/shared/schemas/business";
import { requireMyBusiness } from "../data";
import { BusinessProfileForm } from "../profile-form";
import { VerificationForm } from "./verification-form";

export const metadata: Metadata = { title: "Profile & verification" };

const day = (d: Date | null) => (d ? d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }) : null);

export default async function PartnerProfilePage() {
  const { business: b, services } = await requireMyBusiness();
  const v = b.verification;
  const canSubmit = b.status === "draft" || b.status === "rejected";
  return (
    <div className="space-y-6">
      <PageHeader title="Profile & verification" actions={<Badge tone={BUSINESS_STATUS_TONES[b.status]} dot>{BUSINESS_STATUS_LABELS[b.status]}</Badge>} />
      <Card>
        <CardHeader title="Public profile" description="Members see your name, category, description, city, areas, qualifications and website. Phone and email stay private." />
        <CardBody>
          {b.status === "suspended" ? (
            <p className="text-sm text-ink-muted">Editing is paused while your profile is suspended. Contact FITO support.</p>
          ) : (
            <BusinessProfileForm
              mode="edit"
              verified={b.status === "verified"}
              initial={{ businessName: b.businessName, category: b.category, description: b.description, city: b.city, serviceArea: b.serviceArea, phone: b.phone, email: b.email, website: b.website, credentials: b.credentials }}
            />
          )}
        </CardBody>
      </Card>

      <Card id="verification">
        <CardHeader
          title="Verification"
          description="The FITO team checks the registration or licence details you send against the issuing body before your profile goes live. Send reference numbers or links, not copies of ID."
        />
        <CardBody className="space-y-4">
          {b.status === "rejected" && v.note && (
            <div className="rounded-xl border border-warning/30 bg-warning/8 px-4 py-3 text-sm" role="alert">
              <div className="font-medium">Changes needed</div>
              <p className="text-ink-muted">{v.note}</p>
            </div>
          )}
          {v.documents.length > 0 && !canSubmit && (
            <dl className="divide-y divide-line rounded-xl border border-line text-sm">
              {v.documents.map((d, i) => (
                <div key={i} className="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:gap-4">
                  <dt className="font-medium sm:w-56">{d.label}</dt>
                  <dd className="break-all text-ink-muted">{d.reference}</dd>
                </div>
              ))}
            </dl>
          )}
          {b.status === "pending_review" && <p className="text-sm text-ink-muted">Sent on {day(v.submittedAt)}. You&apos;ll see the decision on your overview.</p>}
          {b.status === "verified" && <p className="text-sm text-ink-muted">Verified on {day(v.reviewedAt)}.</p>}
          {canSubmit && <VerificationForm initial={v.documents} hasActiveService={services.some((s) => s.isActive)} />}
        </CardBody>
      </Card>
    </div>
  );
}
