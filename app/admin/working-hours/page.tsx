import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { WorkingHoursWeek, type WeekDay } from "@/components/admin-working-hours-week";
import { WorkingHoursHolidays, type HolidayItem } from "@/components/admin-working-hours-holidays";
import { WorkingHoursUnavailable, type UnavailableItem } from "@/components/admin-working-hours-unavailable";

export const metadata: Metadata = {
  title: "Working hours",
};

// A blocking route: it reads ?specialistId= to choose whom to show, so it
// renders the full page at request time rather than an instant shell, the
// same way the booking route declares itself.
export const instant = false;

// The administrator's Working hours screen (DEMO-7): for the specialist the
// address names, the week of working hours, the holidays and the unavailable
// times. The rows these sections write are the input the delivered
// availability computation reads, so a saved change shows in the customer
// calendar at once. Without a choice the screen opens on the first
// specialist; an address naming a deleted or unknown one is a not-found
// result, not a borrowed configuration.
export default async function WorkingHoursPage({ searchParams }: PageProps<"/admin/working-hours">) {
  const db = getDb();

  const specialists = db
    .prepare("SELECT id, full_name FROM Specialist ORDER BY full_name")
    .all() as { id: string; full_name: string }[];

  if (specialists.length === 0) {
    return (
      <div className="svc-frame">
        <div className="svc-head">
          <h1>Working hours</h1>
        </div>
        <div className="empty">No specialists yet. Add one from the Specialists screen.</div>
      </div>
    );
  }

  const params = await searchParams;
  const requested = typeof params.specialistId === "string" ? params.specialistId : null;
  const specialist = requested ? specialists.find((s) => s.id === requested) : specialists[0];
  if (!specialist) notFound();

  // All seven days, in the table's weekday order (0 = Sunday through
  // 6 = Saturday); the days without a stored row offer nothing.
  const hours = db
    .prepare("SELECT day_of_week, start_time, end_time FROM WorkingHours WHERE specialist_id = ?")
    .all(specialist.id) as { day_of_week: number; start_time: string; end_time: string }[];
  const week: WeekDay[] = [];
  for (let dow = 0; dow <= 6; dow += 1) week[dow] = { dayOfWeek: dow, works: false, from: "", to: "" };
  for (const row of hours) {
    week[row.day_of_week] = { dayOfWeek: row.day_of_week, works: true, from: row.start_time, to: row.end_time };
  }

  const holidays = (
    db
      .prepare("SELECT id, date, name FROM Holiday WHERE specialist_id = ? ORDER BY date, name")
      .all(specialist.id) as { id: string; date: string; name: string | null }[]
  ).map<HolidayItem>((row) => ({ id: row.id, date: row.date, name: row.name ?? "" }));

  const windows = (
    db
      .prepare(
        "SELECT id, starts_at, ends_at, reason FROM UnavailableTime WHERE specialist_id = ? ORDER BY starts_at",
      )
      .all(specialist.id) as { id: string; starts_at: string; ends_at: string; reason: string | null }[]
  ).map<UnavailableItem>((row) => ({
    id: row.id,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    reason: row.reason ?? "",
  }));

  return (
    <div className="svc-frame">
      <div className="svc-head">
        <h1>Working hours</h1>
      </div>

      <nav className="wh-who" aria-label="Specialist">
        {specialists.map((s) => (
          <Link
            key={s.id}
            className={`nav-link${s.id === specialist.id ? " active" : ""}`}
            href={`/admin/working-hours?specialistId=${s.id}`}
            aria-current={s.id === specialist.id ? "page" : undefined}
          >
            <span className="dot" aria-hidden="true" />
            {s.full_name}
          </Link>
        ))}
      </nav>

      <p className="svc-note">Changes take effect in the booking calendar immediately</p>

      <WorkingHoursWeek key={specialist.id} specialistId={specialist.id} week={week} />
      <WorkingHoursHolidays key={`h-${specialist.id}`} specialistId={specialist.id} holidays={holidays} />
      <WorkingHoursUnavailable
        key={`u-${specialist.id}`}
        specialistId={specialist.id}
        windows={windows}
      />
    </div>
  );
}
