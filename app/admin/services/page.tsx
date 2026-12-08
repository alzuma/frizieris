import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { AdminServices } from "@/components/admin-services-list";

export const metadata: Metadata = {
  title: "Services",
};

// The administrator's service catalog (DEMO-5, with specialists since
// DEMO-6): every service, active and inactive, in one table the screen
// manages through its server actions. Unlike the customer's service menu
// there is no is_active filter: the administrator sees the whole catalog.
export default function AdminServicesPage() {
  const db = getDb();
  const services = db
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
  const associations = db
    .prepare(
      `SELECT ss.service_id AS service_id, sp.id AS id, sp.full_name AS name, sp.is_active AS is_active
       FROM ServiceSpecialist AS ss
       JOIN Specialist AS sp ON sp.id = ss.specialist_id
       ORDER BY sp.full_name`,
    )
    .all() as { service_id: string; id: string; name: string; is_active: number }[];
  const byService = new Map<string, { id: string; name: string; active: boolean }[]>();
  for (const row of associations) {
    const list = byService.get(row.service_id) ?? [];
    list.push({ id: row.id, name: row.name, active: row.is_active === 1 });
    byService.set(row.service_id, list);
  }
  // Every specialist of the cabinet - the Manage specialists dialog lists
  // all of them, not only the ones already checked.
  const allSpecialists = db
    .prepare("SELECT id, full_name AS name, is_active AS is_active FROM Specialist ORDER BY full_name")
    .all() as { id: string; name: string; is_active: number }[];

  return (
    <AdminServices
      services={services.map((service) => ({
        id: service.id,
        name: service.name,
        description: service.description,
        durationMinutes: service.duration_minutes,
        priceCents: service.price_cents,
        active: service.is_active === 1,
        specialists: byService.get(service.id) ?? [],
      }))}
      specialists={allSpecialists.map((specialist) => ({
        id: specialist.id,
        name: specialist.name,
        active: specialist.is_active === 1,
      }))}
    />
  );
}
