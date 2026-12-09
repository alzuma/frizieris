"use client";

// The month view of the Bookings screen (DEMO-8): the Monday-first
// seven-column grid of the shown month, a booking-count badge on each day
// that has confirmed bookings, the month total in the header, and the
// previous and next month. A day opens its timescale view; the new-booking
// modal opens with today pre-filled, per the spec.
import { useState } from "react";
import Link from "next/link";
import { AdminBookingForm, type CatalogOptions } from "./admin-booking-form";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

type Props = {
  year: number;
  month: number; // 1-12
  label: string; // "December 2026"
  counts: Record<string, number>; // date key -> confirmed bookings that day
  total: number; // the month's total confirmed bookings
  today: string; // the shop date key of today
  services: CatalogOptions["services"];
  specialists: CatalogOptions["specialists"];
};

export function AdminBookingsMonth({
  year,
  month,
  label,
  counts,
  total,
  today,
  services,
  specialists,
}: Props) {
  const [creating, setCreating] = useState(false);

  const key = (day: number) => `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  // Monday-first: Sunday (getUTCDay() 0) is the last column.
  const blanks = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  // The trailing blanks that complete the last week row.
  const tail = (7 - (blanks + daysInMonth) % 7) % 7;
  const shifted = (delta: number) => {
    const d = new Date(Date.UTC(year, month - 1 + delta, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  };

  return (
    <div className="svc-frame">
      <div className="svc-head">
        <div>
          <h1>Bookings</h1>
          <p className="bk-sub">
            {label} · {total} confirmed {total === 1 ? "booking" : "bookings"}
          </p>
        </div>
        <div className="bk-head-actions">
          <nav className="bk-month-nav" aria-label="Month">
            <Link
              className="btn-ghost btn-small"
              href={`/admin/bookings?month=${shifted(-1)}`}
              aria-label="Previous month"
            >
              &#8592;
            </Link>
            <Link
              className="btn-ghost btn-small"
              href={`/admin/bookings?month=${shifted(1)}`}
              aria-label="Next month"
            >
              &#8594;
            </Link>
          </nav>
          <button type="button" className="btn-primary btn-small" onClick={() => setCreating(true)}>
            + New booking
          </button>
        </div>
      </div>

      <div className="bk-cal">
        <div className="bk-cal-week">
          {WEEKDAYS.map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>
        <div className="bk-cal-grid">
          {Array.from({ length: blanks }, (_, i) => (
            <span key={`blank-${i}`} className="bk-blank" aria-hidden="true" />
          ))}
          {Array.from({ length: daysInMonth }, (_, i) => {
            const day = i + 1;
            const dateKey = key(day);
            const count = counts[dateKey] ?? 0;
            return (
              <Link
                key={dateKey}
                href={`/admin/bookings?date=${dateKey}`}
                className={`bk-cell${dateKey === today ? " today" : ""}`}
                aria-label={`${dateKey}, ${count} confirmed ${count === 1 ? "booking" : "bookings"}`}
              >
                <span className="bk-dnum">{day}</span>
                {count > 0 ? (
                  <span className="bk-marks" aria-hidden="true">
                    {count === 1 ? <span className="bk-dot" /> : <span className="bk-count">{count}</span>}
                  </span>
                ) : null}
              </Link>
            );
          })}
          {Array.from({ length: tail }, (_, i) => (
            <span key={`tail-${i}`} className="bk-blank" aria-hidden="true" />
          ))}
        </div>
      </div>

      {creating ? (
        <AdminBookingForm
          mode="create"
          initialDate={today}
          services={services}
          specialists={specialists}
          onClose={() => setCreating(false)}
        />
      ) : null}
    </div>
  );
}
