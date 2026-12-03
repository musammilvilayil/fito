import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page";
import { AccessDenied } from "@/components/ui/states";
import { gymToday } from "@/server/modules/members/service";
import { hasPermission, inGym } from "@/server/auth/context";
import { requireStaffContext } from "@/server/auth/page";
import { listPlans } from "@/server/modules/plans/service";
import { gymTransfers } from "@/server/modules/transfers/service";
import { TransferBoard } from "./transfer-board";

export const metadata: Metadata = { title: "Gym transfers" };

const iso = (d: Date | null) => d?.toISOString() ?? null;

export default async function TransfersPage() {
  const ctx = await requireStaffContext();
  if (!hasPermission(ctx, "transfers.approve") && !hasPermission(ctx, "members.manage")) return <AccessDenied />;
  const canDecide = hasPermission(ctx, "transfers.approve");
  const [data, plans] = await inGym(ctx, async (tx) => [await gymTransfers(tx, ctx), canDecide ? await listPlans(tx, ctx) : []] as const);
  const shape = <T extends (typeof data.outgoing)[number] | (typeof data.incoming)[number]>(t: T) => ({
    ...t,
    createdAt: t.createdAt.toISOString(),
    expiresAt: t.expiresAt.toISOString(),
    completedAt: iso(t.completedAt),
    history: t.history.map((h) => ({ ...h, at: h.at.toISOString() })),
  });
  return (
    <>
      <PageHeader
        title="Gym transfers"
        description="Members moving to or from your gym. Your gym's payments and dues stay on your records; a member's data moves only with their consent."
      />
      <TransferBoard
        gymName={ctx.gym.name}
        canDecide={canDecide}
        today={gymToday(ctx)}
        plans={plans.map((p) => ({ id: p.id, name: p.name, pricePaise: p.pricePaise, admissionFeePaise: p.admissionFeePaise }))}
        outgoing={data.outgoing.map(shape)}
        incoming={data.incoming.map(shape)}
      />
    </>
  );
}
