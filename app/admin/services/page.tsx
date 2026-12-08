import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { AdminServices } from "@/components/admin-services-list";

export const metadata: Metadata = {
  title: "Services",
};

// The administrator's service catalog (DEMO-5): every service, active and
// inactive, in one table the screen manages through its server actions.
// Unlike the customer's service menu there is no is_active filter: the
// administrator sees the whole catalog.
export default function AdminServicesPage() {
  const services = getDb()
    .prepare(
      "SELECT id, name, description, duration_minutes, price_cents, is_active FROM Service ORDER BY name",
    )
    .all() as {
    id: string;
    name: string;
    description: string;
    duration_minutes: number;
    price_cents: number;
    is_active: number;
  }[];

  return (
    <AdminServices
      services={services.map((service) => ({
        id: service.id,
        name: service.name,
        description: service.description,
        durationMinutes: service.duration_minutes,
        priceCents: service.price_cents,
        active: service.is_active === 1,
      }))}
    />
  );
}
