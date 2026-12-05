import { BadgeCheck, ChevronRight, SearchX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Stars } from "@/components/business/stars";
import { Card } from "@/components/ui/card";
import { SearchInput } from "@/components/ui/search-input";
import { EmptyState } from "@/components/ui/states";
import { LinkTabs } from "@/components/ui/tabs";
import { cn } from "@/lib/cn";
import { getSession, requireMemberContext } from "@/server/auth/page";
import { searchBusinesses } from "@/server/modules/business/service";
import { BUSINESS_CATEGORIES, BUSINESS_CATEGORY_LABELS, BUSINESS_DISCLOSURE, partnerSearchSchema } from "@/shared/schemas/business";
import { DISCOVER_TABS } from "./tabs";

export const metadata: Metadata = { title: "Discover" };

export default async function DiscoverPage({ searchParams }: { searchParams: Promise<{ category?: string; q?: string }> }) {
  await requireMemberContext();
  const session = (await getSession())!;
  const sp = await searchParams;
  const parsed = partnerSearchSchema.safeParse({ category: sp.category || undefined, q: sp.q || undefined });
  const query = parsed.success ? parsed.data : {};
  const providers = await searchBusinesses(session, query);
  const chip = (active: boolean) =>
    cn("shrink-0 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors", active ? "border-lime bg-lime-soft text-lime" : "border-line text-ink-muted hover:text-ink");
  const withQ = (category?: string) => {
    const p = new URLSearchParams();
    if (category) p.set("category", category);
    if (query.q) p.set("q", query.q);
    const s = p.toString();
    return s ? `/me/discover?${s}` : "/me/discover";
  };

  return (
    <div className="space-y-5">
      <div>
        <div className="eyebrow mb-3">Verified by FITO</div>
        <h1 className="font-display text-[32px] font-bold leading-[1.02] tracking-[-0.04em] sm:text-[38px]">Discover</h1>
        <p className="mt-1 text-sm text-ink-muted">Nutritionists, physiotherapists, coaches and services checked by FITO.</p>
      </div>
      <LinkTabs tabs={DISCOVER_TABS} className="mb-5 mt-1" />
      <Suspense>
        <SearchInput placeholder="Search by name, area or speciality" />
      </Suspense>
      <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" aria-label="Categories">
        <Link href={withQ()} className={chip(!query.category)} aria-current={!query.category ? "page" : undefined}>
          All
        </Link>
        {BUSINESS_CATEGORIES.map((c) => (
          <Link key={c} href={withQ(c)} className={chip(query.category === c)} aria-current={query.category === c ? "page" : undefined}>
            {BUSINESS_CATEGORY_LABELS[c]}
          </Link>
        ))}
      </nav>

      {providers.length === 0 ? (
        <Card>
          <EmptyState
            icon={SearchX}
            title={query.q || query.category ? "No providers match" : "No verified providers yet"}
            description={query.q || query.category ? "Try another category or search." : "Providers appear here once the FITO team has checked their registration."}
          />
        </Card>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          {providers.map((p) => (
            <li key={p.id}>
              <Link href={`/me/discover/${p.id}`} className="flex items-center gap-3 px-4 py-3.5 hover:bg-raised">
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate font-medium">{p.businessName}</span>
                    <BadgeCheck className="size-4 shrink-0 text-lime" aria-label="Verified by FITO" />
                  </span>
                  <span className="block truncate text-[12.5px] text-ink-muted">
                    {BUSINESS_CATEGORY_LABELS[p.category]} · {p.serviceArea ?? p.city}
                  </span>
                  <span className="mt-1 flex items-center gap-1.5 text-[12px] text-ink-subtle">
                    {p.rating ? (
                      <>
                        <Stars rating={p.rating} /> {p.rating} ({p.ratingCount})
                      </>
                    ) : (
                      "No reviews yet"
                    )}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-ink-subtle" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[12px] leading-relaxed text-ink-subtle">{BUSINESS_DISCLOSURE}</p>
    </div>
  );
}
