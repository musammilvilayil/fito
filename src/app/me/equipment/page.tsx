import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { inGym } from "@/server/auth/context";
import { requireMemberContext } from "@/server/auth/page";
import { sequential } from "@/server/db/scope";
import { listEquipment, listFaultReports, myQueue } from "@/server/modules/equipment/service";
import { plural } from "@/shared/text";
import { EquipmentFloor } from "./equipment-floor";

export const metadata: Metadata = { title: "Gym equipment" };

export default async function MemberEquipmentPage() {
  const ctx = await requireMemberContext();
  const [list, entry, reports] = await inGym(ctx, (tx) =>
    sequential(
      () => listEquipment(tx, ctx),
      () => myQueue(tx, ctx),
      () => listFaultReports(tx, ctx),
    ),
  );
  return (
    <div className="space-y-4">
      <Link href="/me" className="inline-flex items-center gap-1.5 px-1 text-[13px] text-ink-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Home
      </Link>
      <div className="px-1">
        <div className="eyebrow mb-3">Gym floor</div>
        <h1 className="font-display text-[32px] font-bold leading-[1.02] tracking-[-0.04em] sm:text-[38px]">Equipment at {ctx.gym.name}</h1>
        <p className="text-sm text-ink-muted">
          {list.items.length ? `Live status of ${plural(list.items.length, "kind")} of equipment. Queue for a machine once you've checked in.` : "The gym hasn't listed its equipment yet."}
        </p>
      </div>
      <EquipmentFloor
        items={list.items.map((i) => ({
          id: i.id,
          name: i.name,
          group: i.group,
          quantity: i.quantity,
          status: i.status,
          outOfServiceReason: i.outOfServiceReason,
          liveState: i.liveState,
          using: i.using,
          waiting: i.waiting,
          waitMinutes: i.waitMinutes,
        }))}
        entry={entry ? { id: entry.id, equipmentId: entry.equipmentId, equipmentName: entry.equipmentName, status: entry.status === "using" ? "using" : "waiting", position: entry.position, canStart: entry.canStart, waitMinutes: entry.waitMinutes } : null}
        reports={reports.slice(0, 5).map((r) => ({ id: r.id, equipmentName: r.equipmentName, status: r.status, resolution: r.resolution, createdAt: r.createdAt.toISOString() }))}
      />
    </div>
  );
}
