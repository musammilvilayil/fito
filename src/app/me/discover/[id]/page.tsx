import { ArrowLeft, BadgeCheck, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SERVICE_MODE_LABELS, servicePrice } from "@/components/business/status";
import { Stars } from "@/components/business/stars";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { getSession, requireMemberContext } from "@/server/auth/page";
import { AppError } from "@/server/errors";
import { businessDetail } from "@/server/modules/business/service";
import { formatINR } from "@/shared/money";
import { BUSINESS_CATEGORY_LABELS, BUSINESS_DISCLOSURE } from "@/shared/schemas/business";
import { ProviderActions } from "./provider-actions";

export const metadata: Metadata = { title: "Provider" };

export default async function ProviderPage({ params }: { params: Promise<{ id: string }> }) {
  await requireMemberContext();
  const session = (await getSession())!;
  const { id } = await params;
  const d = await businessDetail(session, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  const b = d.business;
  const services = d.services.map((s) => ({ id: s.id, title: s.title, price: servicePrice(s.priceType, s.pricePaise, (p) => formatINR(p)) }));

  return (
    <div className="space-y-5">
      <Link href="/me/discover" className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Discover
      </Link>
      <div>
        <p className="eyebrow">{BUSINESS_CATEGORY_LABELS[b.category]}</p>
        <h1 className="mt-3 flex items-center gap-2 font-display text-[32px] font-bold leading-[1.02] tracking-[-0.04em] sm:text-[38px]">
          {b.businessName}
          <BadgeCheck className="size-5 shrink-0 text-lime" aria-label="Verified by FITO" />
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          {b.serviceArea ? `${b.serviceArea}, ${b.city}` : b.city}
          {b.rating ? (
            <span className="ml-2 inline-flex items-center gap-1.5 align-middle">
              <Stars rating={b.rating} /> {b.rating} · {b.ratingCount} review{b.ratingCount === 1 ? "" : "s"}
            </span>
          ) : null}
        </p>
      </div>

      <ProviderActions
        providerId={b.id}
        providerName={b.businessName}
        services={services}
        contact={{ phone: session.user.phone, email: session.user.email }}
        hasOpenEnquiry={d.hasOpenEnquiry}
        canReview={d.canReview}
        myReview={d.myReview}
      />

      <Card>
        <CardHeader title="About" />
        <CardBody className="space-y-3 text-sm">
          <p className="whitespace-pre-wrap text-ink-muted">{b.description}</p>
          {b.credentials && (
            <p>
              <span className="text-ink-subtle">Qualifications: </span>
              {b.credentials}
            </p>
          )}
          {b.website && (
            <a href={b.website} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1.5 font-medium text-lime hover:underline">
              Website <ExternalLink className="size-3.5" />
            </a>
          )}
          {b.verifiedAt && <p className="text-[12.5px] text-ink-subtle">Verified by FITO on {b.verifiedAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })}</p>}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Services" />
        <ul className="divide-y divide-line border-t border-line">
          {d.services.map((s) => (
            <li key={s.id} className="px-5 py-3 text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-medium">{s.title}</span>
                <span className="tabular shrink-0 text-ink">{servicePrice(s.priceType, s.pricePaise, (p) => formatINR(p))}</span>
              </div>
              <p className="text-[12.5px] text-ink-muted">{[s.durationMinutes ? `${s.durationMinutes} min` : null, SERVICE_MODE_LABELS[s.mode]].filter(Boolean).join(" · ")}</p>
              {s.description && <p className="mt-1 text-[13px] text-ink-subtle">{s.description}</p>}
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <CardHeader title="Reviews" description="From members who enquired and heard back." />
        {d.reviews.length === 0 ? (
          <CardBody className="text-sm text-ink-muted">No reviews yet.</CardBody>
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {d.reviews.map((r) => (
              <li key={r.id} className="px-5 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{r.mine ? "You" : r.userName}</span>
                  <Stars rating={r.rating} />
                  <span className="text-[12px] text-ink-subtle">{r.createdAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })}</span>
                </div>
                {r.text && <p className="mt-1 whitespace-pre-wrap text-ink-muted">{r.text}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="text-[12px] leading-relaxed text-ink-subtle">{BUSINESS_DISCLOSURE}</p>
    </div>
  );
}
