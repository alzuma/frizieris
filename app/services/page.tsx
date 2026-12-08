import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import { formatDuration, formatPrice } from "@/lib/format";

export const metadata: Metadata = {
  title: "Services",
};

// The service menu (DEMO-4): every active service with its duration and price,
// and a "Book this service" link that starts the wizard with it pre-selected.
export default function ServicesPage() {
  const services = getDb()
    .prepare(
      "SELECT id, name, description, duration_minutes, price_cents FROM Service WHERE is_active = 1 ORDER BY price_cents, name",
    )
    .all() as { id: string; name: string; description: string; duration_minutes: number; price_cents: number }[];

  return (
    <div className="page">
      <header className="page-head">
        <h1>Services</h1>
        <p className="page-sub">Pick a service to see the specialists who offer it and the free times.</p>
      </header>

      {services.length === 0 ? (
        <div className="bookings-empty">
          <p>No services are available right now.</p>
        </div>
      ) : (
        <div className="service-grid">
          {services.map((s) => (
            <article key={s.id} className="service-card">
              <div className="service-top">
                <h2 className="service-name">{s.name}</h2>
                <span className="service-price">{formatPrice(s.price_cents)}</span>
              </div>
              <p className="service-desc">{s.description}</p>
              <div className="service-bottom">
                <span className="service-duration">{formatDuration(s.duration_minutes)}</span>
                <Link className="btn-primary btn-small" href={`/book?service=${s.id}`}>
                  Book this service
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
