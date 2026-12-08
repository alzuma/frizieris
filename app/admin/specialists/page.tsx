import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { AdminSpecialists } from "@/components/admin-specialists-list";

export const metadata: Metadata = {
  title: "Specialists",
};

// The administrator's Specialists screen (DEMO-6): every specialist, active
// and inactive, joined with the linked account's login email and the names
// of the services the specialist offers. Like the Services screen there is
// no is_active filter: the administrator sees the whole team.
export default function AdminSpecialistsPage() {
  const specialists = getDb()
    .prepare(
      `SELECT sp.id, sp.full_name, sp.bio, sp.is_active, u.email
       FROM Specialist sp
       JOIN User u ON u.id = sp.user_id
       ORDER BY sp.full_name`,
    )
    .all() as {
    id: string;
    full_name: string;
    bio: string;
    is_active: number;
    email: string;
  }[];

  const services = getDb()
    .prepare("SELECT id, name FROM Service ORDER BY name")
    .all() as { id: string; name: string }[];

  const associations = getDb()
    .prepare(
      `SELECT ss.specialist_id, s.id, s.name
       FROM ServiceSpecialist ss
       JOIN Service s ON s.id = ss.service_id
       ORDER BY s.name`,
    )
    .all() as { specialist_id: string; id: string; name: string }[];

  const offered = new Map<string, { id: string; name: string }[]>();
  for (const row of associations) {
    const list = offered.get(row.specialist_id) ?? [];
    list.push({ id: row.id, name: row.name });
    offered.set(row.specialist_id, list);
  }

  return (
    <AdminSpecialists
      specialists={specialists.map((specialist) => ({
        id: specialist.id,
        fullName: specialist.full_name,
        bio: specialist.bio,
        accountEmail: specialist.email,
        services: offered.get(specialist.id) ?? [],
        active: specialist.is_active === 1,
      }))}
      services={services.map((service) => ({ id: service.id, name: service.name }))}
    />
  );
}
