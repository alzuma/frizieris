// The one fixed time zone the shop keeps, and the pure time labels built on
// it. Node-free on purpose: the availability engine (server) and the
// presentation layer (client) both import from here, so nothing in this file
// may pull a Node builtin into the browser bundle.
export const SHOP_ZONE = "Europe/Riga";

// "YYYY-MM-DD" -> "Monday 1 June". Calendar only, so no time zone is involved.
export function dateLabelFromKey(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

// (year, month 1-12) -> "June 2026", for the calendar's month heading.
export function monthLabel(year: number, month1: number): string {
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(
    new Date(Date.UTC(year, month1 - 1, 1)),
  );
}

// ---------- Conversions for the datetime-local inputs ----------
// The working-hours forms send shop-local wall clocks ("YYYY-MM-DDTHH:MM")
// and the tables store the UTC instants. This file is the one home for that
// mapping: the server actions convert form values to UTC before writing, the
// screen converts stored values back for the lists and the edit prefills.

const wallClockCache = new Map<string, Intl.DateTimeFormat>();

function wallClockFormatter(tz: string): Intl.DateTimeFormat {
  let fmt = wallClockCache.get(tz);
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
    wallClockCache.set(tz, fmt);
  }
  return fmt;
}

function wallClockParts(date: Date, tz: string) {
  const parts = wallClockFormatter(tz).formatToParts(date);
  const num = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { year: num("year"), month: num("month"), day: num("day"), hour: num("hour"), minute: num("minute") };
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

// A shop-local wall clock ("YYYY-MM-DDTHH:MM") -> the UTC instant as an ISO
// 8601 string, or null when the value is not a well-formed wall clock. The
// offset is corrected once or twice, so a day-saving boundary is covered
// without a hand-rolled offset table.
export function shopLocalToUtcIso(local: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local.trim());
  if (!m) return null;
  const target = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  let ms = target;
  for (let i = 0; i < 3; i += 1) {
    const p = wallClockParts(new Date(ms), SHOP_ZONE);
    const offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - ms;
    const next = target - offset;
    if (next === ms) break;
    ms = next;
  }
  return new Date(ms).toISOString();
}

// A stored UTC instant -> the "YYYY-MM-DDTHH:MM" wall clock the
// datetime-local input of the shop zone holds for it.
export function utcIsoToShopLocalInput(iso: string): string {
  const p = wallClockParts(new Date(iso), SHOP_ZONE);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}T${pad2(p.hour)}:${pad2(p.minute)}`;
}

// A stored UTC instant -> the shop-zone date and time the person will read.
export function shopDateTimeLabel(iso: string): { date: string; time: string } {
  const dt = new Date(iso);
  const date = new Intl.DateTimeFormat("en-GB", {
    timeZone: SHOP_ZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(dt);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: SHOP_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(dt);
  return { date, time };
}
