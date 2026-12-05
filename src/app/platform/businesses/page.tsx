import { Briefcase } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BUSINESS_STATUS_TONES } from "@/components/business/status";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page";
import { EmptyState } from "@/components/ui/states";
import { cn } from "@/lib/cn";
import { requirePlatformSession } from "@/server/auth/page";
import { platformBusinesses } from "@/server/modules/business/service";
import { BUSINESS_CATEGORY_LABELS, BUSINESS_STATUS_LABELS } from "@/shared/schemas/business";

export const metadata: Metadata = { title: "Business verification" };

const FILTERS = ["pending_review", "verified", "rejected", "suspended", "draft"] as const;

export default async function PlatformBusinessesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const session = await requirePlatformSession();
  const sp = await searchParams;
  const status = sp.status === "all" ? undefined : (FILTERS.find((f) => f === sp.status) ?? "pending_review");
  const rows = await platformBusinesses(session, status);
  return (
    <div className="space-y-4">
      <PageHeader title="Business verification" description="Check each provider's registration details with the issuing body before verifying. Every decision is logged." />
      <div className="flex flex-wrap gap-1.5" role="navigation" aria-label="Filter by status">
        {[...FILTERS.map((f) => ({ key: f as string, label: BUSINESS_STATUS_LABELS[f] })), { key: "all", label: "All" }].map((f) => {
          const active = (status ?? "all") === f.key;
          return (
            <Link
              key={f.key}
              href={`/platform/businesses?status=${f.key}`}
              aria-current={active ? "page" : undefined}
              className={cn("rounded-full border px-3 py-1 text-[13px] font-medium", active ? "border-lime bg-lime-soft text-lime" : "border-line text-ink-muted hover:text-ink")}
            >
              {f.label}
            </Link>
          );
        })}
      </div>
      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={Briefcase} title="Nothing here" description={status === "pending_review" ? "No businesses are waiting for verification." : "No businesses match this filter."} />
        </Card>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel">
          {rows.map((b) => (
            <li key={b._id}>
              <Link href={`/platform/businesses/${b._id}`} className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-raised">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{b.businessName}</span>
                  <span className="block truncate text-[12.5px] text-ink-muted">
                    {BUSINESS_CATEGORY_LABELS[b.category]} · {b.city}
                    {b.verification.submittedAt ? ` · sent ${b.verification.submittedAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}` : ""}
                  </span>
                </span>
                <Badge tone={BUSINESS_STATUS_TONES[b.status]}>{BUSINESS_STATUS_LABELS[b.status]}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
