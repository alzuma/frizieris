import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { dateLabelFromKey, monthLabel } from "@/lib/format";
import { utcIsoToShopLocalInput } from "@/lib/shop-time";
import { AdminBookingsMonth } from "@/components/admin-bookings-month";
import { AdminBookingsDay, type DayBooking } from "@/components/admin-bookings-day";

export const metadata: Metadata = {
  title: "Bookings",
};

// A blocking route: it reads ?date= or ?month= to choose the view, so it
// renders the full page at request time rather than an instant shell, the
// same way the working-hours route declares itself.
export const instant = false;

// The administrator's Bookings screen (DEMO-8): the month calendar of the
// shop's confirmed bookings, and the timescale view of the day the address
// names. Both views open the new-booking modal, and the day view edits and
// cancels its bookings through the P2 server actions. A day view without a
// valid ?date=, or a month view without a valid ?month=, is a not-found
// result, the same way the working-hours screen answers an unknown
// specialist.
export default async function AdminBookingsPage({ searchParams }: PageProps<"/admin/bookings">) {
  const db = getDb();
  const params = await searchParams;
  const bookings = loadConfirmedBookings(db);
  const { services, specialists } = loadCatalogOptions(db);
  const today = utcIsoToShopLocalInput(new Date().toISOString()).slice(0, 10);

  if (typeof params.date === "string") {
    const date = params.date;
    if (!isValidDateKey(date)) notFound();
    const day = bookings.filter((b) => b.date === date);
    const label = `${dateLabelFromKey(date)} ${date.slice(0, 4)}`;
    return (
      <AdminBookingsDay date={date} label={label} bookings={day} services={services} specialists={specialists} />
    );
  }

  // The month: ?month=YYYY-MM when the address names one, the current shop
  // month by default.
  let year: number;
  let month: number;
  if (typeof params.month === "string") {
    const m = /^(\d{4})-(\d{2})$/.exec(params.month);
    if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) notFound();
    year = Number(m[1]);
    month = Number(m[2]);
  } else {
    [year, month] = today.split("-").map(Number);
  }

  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  const counts: Record<string, number> = {};
  let total = 0;
  for (const b of bookings) {
    if (b.date.startsWith(prefix)) {
      counts[b.date] = (counts[b.date] ?? 0) + 1;
      total += 1;
    }
  }

  return (
    <AdminBookingsMonth
      year={year}
      month={month}
      label={monthLabel(year, month)}
      counts={counts}
      total={total}
      today={today}
      services={services}
      specialists={specialists}
    />
  );
}

// The confirmed bookings of the whole shop, joined to the customer, service
// and specialist names the views print. Cancelled and pending bookings stay
// out of this screen entirely; the shop date, start and end are the booking
// instants read back in the shop zone.
function loadConfirmedBookings(db: ReturnType<typeof getDb>): DayBooking[] {
  const rows = db
    .prepare(
      `SELECT b.id, b.customer_id, b.service_id, b.specialist_id, b.starts_at, b.ends_at, b.notes,
              u.full_name AS customer, u.phone AS customer_phone,
              s.name AS service, sp.full_name AS specialist
       FROM Booking b
       JOIN User u ON u.id = b.customer_id
       JOIN Service s ON s.id = b.service_id
       JOIN Specialist sp ON sp.id = b.specialist_id
       WHERE b.status = 'confirmed'
       ORDER BY b.starts_at, sp.full_name`,
    )
    .all() as {
    id: string;
    customer_id: string;
    service_id: string;
    specialist_id: string;
    starts_at: string;
    ends_at: string;
    notes: string | null;
    customer: string;
    customer_phone: string | null;
    service: string;
    specialist: string;
  }[];
  return rows.map((row) => ({
    id: row.id,
    customerId: row.customer_id,
    customerName: row.customer,
    customerPhone: row.customer_phone,
    serviceId: row.service_id,
    service: row.service,
    specialistId: row.specialist_id,
    specialist: row.specialist,
    date: utcIsoToShopLocalInput(row.starts_at).slice(0, 10),
    start: utcIsoToShopLocalInput(row.starts_at).slice(11, 16),
    end: utcIsoToShopLocalInput(row.ends_at).slice(11, 16),
    notes: row.notes,
  }));
}

// The active services and specialists for the modal's selects; the
// specialist's serviceIds keep the select to the services the specialist
// actually offers.
function loadCatalogOptions(db: ReturnType<typeof getDb>) {
  const services = (
    db.prepare("SELECT id, name FROM Service WHERE is_active = 1 ORDER BY name").all() as {
      id: string;
      name: string;
    }[]
  ).map((row) => ({ id: row.id, name: row.name }));
  const specialists = db
    .prepare("SELECT id, full_name FROM Specialist WHERE is_active = 1 ORDER BY full_name")
    .all() as { id: string; full_name: string }[];
  const links = db
    .prepare("SELECT service_id, specialist_id FROM ServiceSpecialist")
    .all() as { service_id: string; specialist_id: string }[];
  return {
    services,
    specialists: specialists.map((row) => ({
      id: row.id,
      name: row.full_name,
      serviceIds: links.filter((l) => l.specialist_id === row.id).map((l) => l.service_id),
    })),
  };
}

function isValidDateKey(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}
