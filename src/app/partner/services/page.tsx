import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page";
import { requireMyBusiness } from "../data";
import { ServiceList } from "./service-list";

export const metadata: Metadata = { title: "Services" };

export default async function PartnerServicesPage() {
  const { services } = await requireMyBusiness();
  return (
    <div>
      <PageHeader title="Services" description="What members can enquire about. Prices are shown as a guide; you agree the final price with each member." />
      <ServiceList
        services={services.map((s) => ({
          id: s._id,
          title: s.title,
          description: s.description,
          priceType: s.priceType,
          pricePaise: s.pricePaise,
          durationMinutes: s.durationMinutes,
          mode: s.mode,
          isActive: s.isActive,
        }))}
      />
    </div>
  );
}
