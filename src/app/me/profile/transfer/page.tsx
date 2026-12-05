import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { formatINR } from "@/shared/money";
import { inGym } from "@/server/auth/context";
import { getSession, requireMemberContext } from "@/server/auth/page";
import { memberBilling } from "@/server/modules/portal/service";
import { myTransfers } from "@/server/modules/transfers/service";
import { TransferFlow } from "./transfer-flow";

export const metadata: Metadata = { title: "Move to another gym" };

/** Gym Transfer for the member: request, follow both gyms' decisions, consent and complete. */
export default async function TransferPage() {
  const ctx = await requireMemberContext();
  const session = (await getSession())!;
  const [transfers, billing] = await Promise.all([myTransfers(session), inGym(ctx, (tx) => memberBilling(tx, ctx))]);
  const due = billing.memberships.reduce((s, m) => s + Math.max(0, m.outstandingPaise), 0);

  return (
    <div className="space-y-5">
      <Link href="/me/profile" className="inline-flex items-center gap-1 text-[13px] text-ink-muted hover:text-ink">
        <ChevronLeft className="size-4" /> Profile
      </Link>
      <div>
        <div className="eyebrow mb-3">Gym transfer</div>
        <h1 className="font-display text-[32px] font-bold leading-[1.02] tracking-[-0.04em] sm:text-[38px]">Move to another gym</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Your FITO account belongs to one gym at a time. A transfer moves it from {ctx.gym.name} to a new gym once both gyms agree and you choose what to share.
        </p>
      </div>
      <TransferFlow
        currentGym={ctx.gym.name}
        duesLabel={due > 0 ? formatINR(due) : null}
        transfers={transfers.map((t) => ({
          ...t,
          createdAt: t.createdAt.toISOString(),
          expiresAt: t.expiresAt.toISOString(),
          completedAt: t.completedAt?.toISOString() ?? null,
          history: t.history.map((h) => ({ ...h, at: h.at.toISOString() })),
        }))}
      />
    </div>
  );
}
