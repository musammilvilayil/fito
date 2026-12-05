import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BUSINESS_STATUS_TONES, SERVICE_MODE_LABELS, servicePrice } from "@/components/business/status";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page";
import { requirePlatformSession } from "@/server/auth/page";
import { AppError } from "@/server/errors";
import { platformBusinessDetail } from "@/server/modules/business/service";
import { formatINR } from "@/shared/money";
import { BUSINESS_CATEGORY_LABELS, BUSINESS_STATUS_LABELS } from "@/shared/schemas/business";
import { DecisionPanel } from "./decision-panel";

export const metadata: Metadata = { title: "Business" };

const when = (d: Date | null | undefined) => (d ? d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "–");

export default async function PlatformBusinessPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePlatformSession();
  const { id } = await params;
  const data = await platformBusinessDetail(session, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  const { business: b, owner, services, enquiries } = data;
  const v = b.verification;
  return (
    <div className="space-y-5">
      <Link href="/platform/businesses" className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Verification queue
      </Link>
      <PageHeader
        title={b.businessName}
        description={`${BUSINESS_CATEGORY_LABELS[b.category]} · ${b.city}${b.serviceArea ? ` · ${b.serviceArea}` : ""}`}
        actions={<Badge tone={BUSINESS_STATUS_TONES[b.status]} dot>{BUSINESS_STATUS_LABELS[b.status]}</Badge>}
      />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-5">
          <Card>
            <CardHeader title="Registration details sent" description={v.submittedAt ? `Sent ${when(v.submittedAt)}` : "Not sent yet"} />
            <CardBody>
              {v.documents.length === 0 ? (
                <p className="text-sm text-ink-muted">No registration details yet.</p>
              ) : (
                <dl className="divide-y divide-line rounded-xl border border-line text-sm">
                  {v.documents.map((d, i) => (
                    <div key={i} className="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:gap-4">
                      <dt className="font-medium sm:w-56">{d.label}</dt>
                      <dd className="break-all text-ink-muted">{d.reference}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {b.credentials && <p className="mt-3 text-sm"><span className="text-ink-subtle">Qualifications shown publicly: </span>{b.credentials}</p>}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Public profile" />
            <CardBody className="space-y-3 text-sm">
              <p className="whitespace-pre-wrap text-ink-muted">{b.description}</p>
              {b.website && (
                <p>
                  <span className="text-ink-subtle">Website: </span>
                  <a href={b.website} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-lime hover:underline">{b.website}</a>
                </p>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={`Services (${services.length})`} description={`${enquiries} enquir${enquiries === 1 ? "y" : "ies"} received`} />
            {services.length === 0 ? (
              <CardBody className="text-sm text-ink-muted">No services listed.</CardBody>
            ) : (
              <ul className="divide-y divide-line border-t border-line text-sm">
                {services.map((s) => (
                  <li key={s._id} className="px-5 py-2.5">
                    <span className="font-medium">{s.title}</span>
                    {!s.isActive && <span className="text-ink-subtle"> (hidden)</span>}
                    <span className="block text-[12.5px] text-ink-muted">
                      {[servicePrice(s.priceType, s.pricePaise, (p) => formatINR(p)), s.durationMinutes ? `${s.durationMinutes} min` : null, SERVICE_MODE_LABELS[s.mode]].filter(Boolean).join(" · ")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <div className="space-y-5">
          <Card>
            <CardHeader title="Decision" />
            <CardBody>
              <DecisionPanel id={b._id} status={b.status} />
              {v.reviewedAt && (
                <p className="mt-4 border-t border-line pt-3 text-[12.5px] text-ink-muted">
                  Last decision {when(v.reviewedAt)}
                  {v.note ? `: ${v.note}` : ""}
                </p>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Account holder" description="Private. Use to contact them about verification only." />
            <CardBody className="space-y-1.5 text-sm">
              <p className="font-medium">{owner?.fullName ?? "Unknown"}</p>
              {owner?.phone && <p className="text-ink-muted">{owner.phone}</p>}
              {owner?.email && <p className="break-all text-ink-muted">{owner.email}</p>}
              {(b.phone || b.email) && (
                <p className="pt-2 text-[12.5px] text-ink-subtle">
                  Business contact: {[b.phone, b.email].filter(Boolean).join(" · ")}
                </p>
              )}
              <p className="pt-1 text-[12.5px] text-ink-subtle">Account since {when(owner?.createdAt)}</p>
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
