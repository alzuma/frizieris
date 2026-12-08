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
