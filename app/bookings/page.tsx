import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { formatPrice, shopDateTimeLabel } from "@/lib/format";
import { CancelBooking } from "@/components/cancel-booking";

export const metadata: Metadata = {
  title: "My bookings",
};

// A blocking route: the list depends on the signed-in session and on the
// current time, so it renders at request time and takes no instant shell.
export const instant = false;

type BookingRow = {
  id: string;
  service_id: string;
  starts_at: string;
  status: string;
  service_name: string;
  price_cents: number;
  specialist_name: string;
};

// The signed-in person's bookings, upcoming first (soonest at the top) and the
// rest newest-first. Dates and times are formatted here, on the server, in the
// shop zone so they agree with the times the booking wizard offered. Cancel is
// offered only on a confirmed booking that has not started.
export default async function BookingsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fbookings");

  const rows = getDb()
    .prepare(
      `SELECT b.id, b.starts_at, b.status, s.id AS service_id, s.name AS service_name, s.price_cents, sp.full_name AS specialist_name
         FROM Booking b
         JOIN Service s ON s.id = b.service_id
         JOIN Specialist sp ON sp.id = b.specialist_id
        WHERE b.customer_id = ?`,
    )
    .all(user.id) as BookingRow[];

  // Anchor "now" to a dynamic data access, in the page body, so it is read at
  // request time and never baked into a prerendered shell. (The session read
  // above happens in a helper, which the static analysis does not see.)
  await connection();
  // Server component: the clock is read once per request, so this impure call
  // is intended - the React-compiler purity rule targets client components.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const items = rows.map((row) => {
    const { date, time } = shopDateTimeLabel(row.starts_at);
    return { ...row, dateLabel: date, timeLabel: time, upcoming: row.status === "confirmed" && Date.parse(row.starts_at) > now };
  });

  const upcoming = items.filter((i) => i.upcoming).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const rest = items.filter((i) => !i.upcoming).sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at));
  const ordered = [...upcoming, ...rest];

  return (
    <div className="page">
      <header className="page-head">
        <h1>My bookings</h1>
        <p className="page-sub">Your upcoming appointments, and the ones you have had or cancelled.</p>
      </header>

      {ordered.length === 0 ? (
        <div className="bookings-empty">
          <p>No appointments yet.</p>
          <Link className="btn-primary" href="/book">
            Book an appointment
          </Link>
        </div>
      ) : (
        <div className="booking-list">
          {ordered.map((item) => (
            <article key={item.id} className={`booking-card${item.upcoming ? " upcoming" : ""}`}>
              <div className="booking-main">
                <div className="booking-title-row">
                  <h2 className="booking-service">{item.service_name}</h2>
                  <span
                    className={`tag ${item.upcoming ? "tag-ok" : item.status === "cancelled" ? "tag-cancelled" : "tag-past"}`}
                  >
                    {item.status === "cancelled" ? "Cancelled" : "Confirmed"}
                  </span>
                </div>
                <p className="booking-when">
                  {item.dateLabel} at {item.timeLabel}
                </p>
                <p className="booking-with">
                  {item.specialist_name} &middot; {formatPrice(item.price_cents)}
                </p>
              </div>
              <div className="booking-side">
                {item.upcoming ? (
                  <CancelBooking bookingId={item.id} />
                ) : item.status === "cancelled" ? (
                  <Link className="btn-ghost btn-small" href={`/book?service=${item.service_id}`}>
                    Book another
                  </Link>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
