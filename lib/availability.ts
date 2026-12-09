// The availability engine (DEMO-4): for one service and one specialist, which
// days and start times of the coming month can be booked. A slot is available
// only if it falls inside the specialist's working hours for that weekday, is
// not a holiday, is not inside an unavailable window, does not overlap a
// confirmed booking of that specialist, spans the service's full duration and
// - for today only - starts no earlier than now. Slots are offered on a
// 30-minute step.
//
// Conventions pinned by the spec:
//  - stored times are UTC ISO 8601 strings (the schema convention);
//  - WorkingHours start_time / end_time are shop-local "HH:MM" strings;
//  - day_of_week is 0 = Sunday through 6 = Saturday;
//  - every display and "now" computation uses the one fixed shop zone.
//
// Pure data in / data out: it reads rows and returns plain, serialisable
// values, so the booking actions and the calendar screen consume it without a
// browser, and DEMO-9 reuses it for the administrator flow.
import { getDb } from "./db";
import { SHOP_ZONE } from "./shop-time";

export { SHOP_ZONE };
const SLOT_STEP_MINUTES = 30;

export type Slot = {
  // Shop-local wall time, e.g. "09:00".
  time: string;
  // The UTC instant the booking would start at, ISO 8601.
  startUtc: string;
};

export type Availability = {
  // The window, as shop-local "YYYY-MM-DD" dates, both inclusive.
  from: string;
  to: string;
  // Only the days that have at least one offerable slot, keyed by date.
  days: Record<string, Slot[]>;
  // Dates in the window that are holidays, so the calendar can mark them.
  holidays: string[];
};

// ---------- Time-zone helpers ----------
// Europe/Riga sits one or two hours ahead of UTC, so a wall clock maps to a
// UTC instant by correcting the offset once or twice. The helpers below do
// that with the platform's zone data, so day saving time is handled without a
// hand-rolled offset table.

const zoneCache = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(tz: string): Intl.DateTimeFormat {
  let fmt = zoneCache.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    zoneCache.set(tz, fmt);
  }
  return fmt;
}

function zoneParts(date: Date, tz: string): { year: number; month: number; day: number; hour: number; minute: number } {
  const parts = zoneFormatter(tz).formatToParts(date);
  const num = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { year: num("year"), month: num("month"), day: num("day"), hour: num("hour"), minute: num("minute") };
}

// The UTC instant (epoch ms) of a shop-local wall clock. If the wall clock
// read as if it were UTC is "target", the true instant E satisfies
// E + offset(E) = target, so E = target - offset; iterating once or twice
// covers the one-hour shift either side of a day-saving boundary.
function zonedTimeToMs(y: number, m: number, d: number, h: number, min: number, tz: string): number {
  const target = Date.UTC(y, m - 1, d, h, min);
  let ms = target;
  for (let i = 0; i < 3; i++) {
    const p = zoneParts(new Date(ms), tz);
    const offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - ms;
    const next = target - offset;
    if (next === ms) break;
    ms = next;
  }
  return ms;
}

// ---------- Small date arithmetic, all on shop-local calendar dates ----------

type DateParts = { y: number; m: number; d: number };

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function dateKey(y: number, m: number, d: number): string {
  return `${y}-${pad(m)}-${pad(d)}`;
}

function timeKey(h: number, min: number): string {
  return `${pad(h)}:${pad(min)}`;
}

function parseHhMm(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function weekdayOf(p: DateParts): number {
  // 0 = Sunday through 6 = Saturday, from the calendar date.
  return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
}

function msOf(p: DateParts): number {
  return Date.UTC(p.y, p.m - 1, p.d);
}

function afterDate(a: DateParts, b: DateParts): boolean {
  return msOf(a) > msOf(b);
}

// Add one calendar month, clamping the day to the target month's length.
function addOneMonth(p: DateParts): DateParts {
  const y2 = p.y + Math.floor(p.m / 12);
  const m2 = (p.m % 12) + 1;
  const daysInTarget = new Date(Date.UTC(y2, m2, 0)).getUTCDate();
  return { y: y2, m: m2, d: Math.min(p.d, daysInTarget) };
}

function advanceOneDay(p: DateParts): void {
  const next = new Date(msOf(p) + 86_400_000);
  p.y = next.getUTCFullYear();
  p.m = next.getUTCMonth() + 1;
  p.d = next.getUTCDate();
}

type Interval = { start: number; end: number };

function toInterval(startsAt: string, endsAt: string): Interval {
  return { start: Date.parse(startsAt), end: Date.parse(endsAt) };
}

// Two half-open intervals on the epoch-ms line overlap.
function overlaps(start: number, len: number, other: Interval): boolean {
  return start < other.end && start + len > other.start;
}

// ---------- The engine ----------

export type AvailabilityOptions = {
  serviceId: string;
  specialistId: string;
  // Injectable "now" so the tests pin the today cutoff; defaults to the clock.
  now?: Date;
  // Injectable shop zone; defaults to the one fixed zone.
  zone?: string;
  // The id of a confirmed booking whose own overlap does not block the slots
  // (DEMO-8): the administrator's edit modal keeps the booking's current time
  // offered while every other booking still blocks.
  excludeBookingId?: string;
};

/**
 * The offerable days and start times for a service and specialist, from today
 * through one calendar month ahead (both inclusive), in the shop zone.
 */
export function getAvailability(opts: AvailabilityOptions): Availability {
  const tz = opts.zone ?? SHOP_ZONE;
  const now = opts.now ?? new Date();

  const db = getDb();
  const service = db
    .prepare("SELECT duration_minutes FROM Service WHERE id = ?")
    .get(opts.serviceId) as { duration_minutes: number } | undefined;
  if (!service) return { from: "", to: "", days: {}, holidays: [] };
  const duration = service.duration_minutes;

  const hoursByWeekday = new Map<number, { start: number; end: number }>();
  for (const row of db
    .prepare("SELECT day_of_week, start_time, end_time FROM WorkingHours WHERE specialist_id = ?")
    .all(opts.specialistId) as { day_of_week: number; start_time: string; end_time: string }[]) {
    hoursByWeekday.set(row.day_of_week, { start: parseHhMm(row.start_time), end: parseHhMm(row.end_time) });
  }

  const holidayDates = new Set<string>(
    (
      db.prepare("SELECT date FROM Holiday WHERE specialist_id = ?").all(opts.specialistId) as { date: string }[]
    ).map((row) => row.date),
  );

  const unavailable: Interval[] = (
    db
      .prepare("SELECT starts_at, ends_at FROM UnavailableTime WHERE specialist_id = ?")
      .all(opts.specialistId) as { starts_at: string; ends_at: string }[]
  ).map((row) => toInterval(row.starts_at, row.ends_at));

  const bookingRows = db
    .prepare("SELECT id, starts_at, ends_at FROM Booking WHERE specialist_id = ? AND status = 'confirmed'")
    .all(opts.specialistId) as { id: string; starts_at: string; ends_at: string }[];
  const bookings: Interval[] = bookingRows
    .filter((row) => row.id !== opts.excludeBookingId)
    .map((row) => toInterval(row.starts_at, row.ends_at));

  const nowParts = zoneParts(now, tz);
  const from: DateParts = { y: nowParts.year, m: nowParts.month, d: nowParts.day };
  const to = addOneMonth(from);
  const fromKey = dateKey(from.y, from.m, from.d);
  const nowMs = now.getTime();
  const slotLenMs = duration * 60 * 1000;

  const days: Record<string, Slot[]> = {};
  const holidays: string[] = [];
  const cursor: DateParts = { ...from };

  while (!afterDate(cursor, to)) {
    const key = dateKey(cursor.y, cursor.m, cursor.d);

    if (holidayDates.has(key)) {
      holidays.push(key);
    } else {
      const hours = hoursByWeekday.get(weekdayOf(cursor));
      if (hours) {
        const slots: Slot[] = [];
        for (let t = hours.start; t + duration <= hours.end; t += SLOT_STEP_MINUTES) {
          const h = Math.floor(t / 60);
          const min = t % 60;
          const startMs = zonedTimeToMs(cursor.y, cursor.m, cursor.d, h, min, tz);
          // For today only, drop any slot that has already started.
          if (key === fromKey && startMs < nowMs) continue;
          if (unavailable.some((w) => overlaps(startMs, slotLenMs, w))) continue;
          if (bookings.some((b) => overlaps(startMs, slotLenMs, b))) continue;
          slots.push({ time: timeKey(h, min), startUtc: new Date(startMs).toISOString() });
        }
        if (slots.length > 0) days[key] = slots;
      }
    }
    advanceOneDay(cursor);
  }

  return { from: fromKey, to: dateKey(to.y, to.m, to.d), days, holidays };
}
