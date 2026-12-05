import { CalendarCheck, CheckCircle2, Circle, Inbox, MessageSquare, Star } from "lucide-react";
import Link from "next/link";
import { BUSINESS_STATUS_TONES } from "@/components/business/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader, StatCard } from "@/components/ui/page";
import { EmptyState } from "@/components/ui/states";
import { requireBusinessSession } from "@/server/auth/page";
import { partnerInbox } from "@/server/modules/business/service";
import { BUSINESS_CATEGORY_LABELS, BUSINESS_DISCLOSURE, BUSINESS_STATUS_LABELS } from "@/shared/schemas/business";
import { getMyBusiness } from "./data";
import { BusinessProfileForm } from "./profile-form";


export default async function PartnerHome() {
  const session = await requireBusinessSession();
  const data = await getMyBusiness();

  if (!data) {
    return (
      <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div>
          <PageHeader eyebrow="FITO for business" title="Reach members who are already training" description="List your practice for members of FITO gyms. Members contact you directly; you arrange and get paid for services yourself." />
          <ol className="space-y-4 text-sm">
            {[
              ["Create your profile", "Tell members what you offer and where."],
              ["Add your services", "Prices, session length and whether you work in person or online."],
              ["Get verified", "Send your registration or licence details. The FITO team checks them before your profile goes live."],
              ["Answer enquiries", "Members choose what contact and health details to share with you."],
            ].map(([title, body], i) => (
              <li key={title} className="flex gap-3">
                <span className="tabular grid size-7 shrink-0 place-items-center rounded-full bg-lime-soft text-[13px] font-semibold text-lime">{i + 1}</span>
                <span>
                  <span className="block font-medium text-ink">{title}</span>
                  <span className="text-ink-muted">{body}</span>
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-6 text-[12.5px] leading-relaxed text-ink-subtle">{BUSINESS_DISCLOSURE}</p>
        </div>
        <Card>
          <CardHeader title="Your business" description={`Signed in as ${session.user.fullName}. You can keep using your gym account as normal.`} />
          <CardBody>
            <BusinessProfileForm mode="create" />
          </CardBody>
        </Card>
      </div>
    );
  }

  const { business: b, services, stats } = data;
  const recent = await partnerInbox(session, "new");
  const activeServices = services.filter((s) => s.isActive).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title={b.businessName}
        description={`${BUSINESS_CATEGORY_LABELS[b.category]} · ${b.city}`}
        actions={<Badge tone={BUSINESS_STATUS_TONES[b.status]} dot>{BUSINESS_STATUS_LABELS[b.status]}</Badge>}
      />

      {b.status === "draft" || b.status === "rejected" ? (
        <Card>
          <CardHeader
            title={b.status === "rejected" ? "Changes needed before you go live" : "Finish setting up to go live"}
            description={b.status === "rejected" && b.verification.note ? `Note from the FITO team: ${b.verification.note}` : "Members can find you once the FITO team has verified your details."}
          />
          <CardBody>
            <ul className="space-y-3 text-sm">
              <Step done label="Profile details" href="/partner/profile" />
              <Step done={activeServices > 0} label="At least one active service" href="/partner/services" />
              <Step done={false} label={b.status === "rejected" ? "Update and resubmit your registration details" : "Send your registration details for verification"} href="/partner/profile#verification" />
            </ul>
          </CardBody>
        </Card>
      ) : b.status === "pending_review" ? (
        <Notice tone="info" title="In review">
          The FITO team is checking the details you sent. You&apos;ll see the result here. You can keep editing services meanwhile.
        </Notice>
      ) : b.status === "suspended" ? (
        <Notice tone="danger" title="Your profile is suspended">
          Members can&apos;t see you or receive replies right now.{b.verification.note ? ` Reason: ${b.verification.note}` : ""} Contact FITO support to resolve it.
        </Notice>
      ) : (
        <Notice tone="success" title="Live in Discover">
          Members of FITO gyms can find you under {BUSINESS_CATEGORY_LABELS[b.category]}.
        </Notice>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="New enquiries" value={stats.newEnquiries} icon={Inbox} tone={stats.newEnquiries ? "lime" : "default"} />
        <StatCard label="Enquiries, last 30 days" value={stats.enquiries30} icon={MessageSquare} />
        <StatCard label="Booked, last 30 days" value={stats.booked30} icon={CalendarCheck} />
        <StatCard label="Rating" value={stats.rating ?? "–"} hint={stats.ratingCount ? `${stats.ratingCount} review${stats.ratingCount === 1 ? "" : "s"}` : "No reviews yet"} icon={Star} />
      </div>

      <Card>
        <CardHeader
          title="Waiting for your reply"
          action={
            <Button asChild variant="ghost" size="sm">
              <Link href="/partner/enquiries">All enquiries</Link>
            </Button>
          }
        />
        {recent.length === 0 ? (
          <EmptyState icon={Inbox} title="You're all caught up" description={b.status === "verified" ? "New enquiries from members appear here." : "Enquiries start once your profile is verified."} className="py-10" />
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {recent.slice(0, 6).map((e) => (
              <li key={e._id}>
                <Link href={`/partner/enquiries?open=${e._id}`} className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-raised">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{e.userName}</span>
                    <span className="block truncate text-[12.5px] text-ink-muted">{e.serviceTitle ? `${e.serviceTitle} · ` : ""}{e.message}</span>
                  </span>
                  <time className="shrink-0 text-[12px] text-ink-subtle" dateTime={e.createdAt.toISOString()}>
                    {e.createdAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}
                  </time>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Step({ done, label, href }: { done: boolean; label: string; href: string }) {
  return (
    <li className="flex items-center gap-3">
      {done ? <CheckCircle2 className="size-5 shrink-0 text-success" aria-label="Done" /> : <Circle className="size-5 shrink-0 text-ink-subtle" aria-label="To do" />}
      <span className={done ? "flex-1 text-ink-muted" : "flex-1 font-medium"}>{label}</span>
      {!done && (
        <Button asChild size="sm" variant="secondary">
          <Link href={href}>Open</Link>
        </Button>
      )}
    </li>
  );
}

function Notice({ tone, title, children }: { tone: "info" | "success" | "danger"; title: string; children: React.ReactNode }) {
  const cls = { info: "border-info/25 bg-info/6", success: "border-success/25 bg-success/6", danger: "border-danger/25 bg-danger/6" }[tone];
  return (
    <div className={`rounded-2xl border px-5 py-4 text-sm ${cls}`} role={tone === "danger" ? "alert" : "status"}>
      <div className="font-semibold text-ink">{title}</div>
      <p className="mt-0.5 text-ink-muted">{children}</p>
    </div>
  );
}
