import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { BookWizard, type ServiceItem, type SpecialistItem } from "@/components/book-wizard";

export const metadata: Metadata = {
  title: "Book an appointment",
};

// A blocking route: it reads ?service= to preselect, so it renders the full
// page at request time rather than an instant shell.
export const instant = false;

// The wizard's data: the active services, and for each one the active
// specialists who offer it. All read on the server; the wizard is a client
// component that steps through them and asks the engine for times on demand.
export default async function BookPage({ searchParams }: PageProps<"/book">) {
  const db = getDb();

  const services = db
    .prepare(
      "SELECT id, name, description, duration_minutes, price_cents FROM Service WHERE is_active = 1 ORDER BY price_cents, name",
    )
    .all() as { id: string; name: string; description: string; duration_minutes: number; price_cents: number }[];

  const associations = db
    .prepare(
      `SELECT ss.service_id, sp.id, sp.full_name, sp.bio
         FROM ServiceSpecialist ss
         JOIN Specialist sp ON sp.id = ss.specialist_id
        WHERE sp.is_active = 1
        ORDER BY sp.full_name`,
    )
    .all() as { service_id: string; id: string; full_name: string; bio: string }[];

  const offerings: Record<string, SpecialistItem[]> = {};
  for (const row of associations) {
    (offerings[row.service_id] ??= []).push({ id: row.id, fullName: row.full_name, bio: row.bio });
  }

  const serviceItems: ServiceItem[] = services.map((s) => ({
    id: s.id,
    name: s.name,
    description: s.description,
    durationMinutes: s.duration_minutes,
    priceCents: s.price_cents,
  }));

  // /book?service=<id> arrives pre-selected when a person clicks "Book this
  // service" on the services screen; an unknown id is simply ignored.
  const params = await searchParams;
  const requested = typeof params.service === "string" ? params.service : null;
  const initialServiceId = requested && serviceItems.some((s) => s.id === requested) ? requested : null;

  return <BookWizard services={serviceItems} offerings={offerings} initialServiceId={initialServiceId} />;
}
