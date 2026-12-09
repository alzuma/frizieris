// @vitest-environment jsdom
// T12, T13 and T17 (DEMO-8): the Bookings screen views, proven by rendering
// the real page against a temporary database - the month calendar with its
// Monday-first grid, count badges and month total; the day timescale with
// its per-specialist columns, side-by-side same-time bookings, card
// contents, the cancelled booking's absence and the empty state; and the
// no-access redirect for a signed-in customer on the new address.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";

const h = vi.hoisted(() => ({ cookieJar: new Map<string, string>() }));

vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => {
        const value = h.cookieJar.get(name);
        return value === undefined ? undefined : { name, value };
      },
      set: (name: string, value: string) => {
        h.cookieJar.set(name, value);
      },
      delete: (name: string) => {
        h.cookieJar.delete(name);
      },
      has: (name: string) => h.cookieJar.has(name),
    }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { getDb, closeDb } from "../lib/db";
import { createAccount, signIn } from "../lib/auth";
import { SESSION_COOKIE } from "../lib/session";
import { proxy } from "../proxy";
import { monthLabel } from "../lib/format";
import { shopLocalToUtcIso, utcIsoToShopLocalInput } from "../lib/shop-time";

// Seeded ids (migrations 003 and 004).
const JANIS = "5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11";
const MARIS = "5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22";
const HAIRCUT = "9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01";
const COLOUR = "9a1b2c3d-0004-4a6b-8c7d-0a1b2c3d4e04";

let dir: string;

const DAY_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Riga",
  weekday: "short",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
function shopDay(offsetDays: number): { key: string; weekday: string } {
  const instant = Date.now() + offsetDays * 86_400_000;
  const parts = DAY_FMT.formatToParts(new Date(instant));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { key: `${get("year")}-${get("month")}-${get("day")}`, weekday: get("weekday") };
}
// The first Monday-Friday at least one day out.
function futureWorkday(): string {
  let offset = 1;
  let day = shopDay(offset);
  while (day.weekday === "Sat" || day.weekday === "Sun") {
    offset += 1;
    day = shopDay(offset);
  }
  return day.key;
}

function formData(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

// The page is awaited before rendering, the same way the working-hours
// screen is rendered in its tests: the element is ready, so the screen is
// fully painted when this resolves. An address without a valid ?date= or
// ?month= rejects here with the page's not-found error, and nothing is
// rendered.
function renderBookings(searchParams: Record<string, string> = {}) {
  return import("../app/admin/bookings/page")
    .then((m) => m.default({ params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) }))
    .then((element) => render(element));
}

function seedBooking(
  id: string,
  customerId: string,
  serviceId: string,
  specialistId: string,
  date: string,
  time: string,
  minutes: number,
  status: "confirmed" | "cancelled" = "confirmed",
  notes: string | null = null,
): void {
  const startUtc = shopLocalToUtcIso(`${date}T${time}`) as string;
  getDb()
    .prepare(
      "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(id, customerId, serviceId, specialistId, startUtc, new Date(Date.parse(startUtc) + minutes * 60_000).toISOString(), status, notes);
}

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-bookings-screen-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "fresh.db");
  h.cookieJar.clear();
  const db = getDb();
  db.prepare(
    "INSERT INTO User (id, email, password_hash, full_name, phone, role) VALUES ('ca', 'anna-c@example.com', 'x', 'Anna Ozola', '26001001', 'customer')",
  ).run();
  db.prepare(
    "INSERT INTO User (id, email, password_hash, full_name, phone, role) VALUES ('cb', 'baldurs-c@example.com', 'x', 'Baldurs Krievs', '26001002', 'customer')",
  ).run();
});

afterEach(() => {
  closeDb();
  cleanup();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("T12 the month view", () => {
  it("shows the Monday-first grid, the count badges, the month total and the month navigation", async () => {
    // The shop month two ahead: whole month in the future, no today cell.
    const now = utcIsoToShopLocalInput(new Date().toISOString()).slice(0, 10);
    const [y, m] = now.split("-").map(Number);
    const shown = new Date(Date.UTC(y, m - 1 + 2, 1));
    const year = shown.getUTCFullYear();
    const month = shown.getUTCMonth() + 1;
    const key = (day: number) => `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

    seedBooking("m1", "ca", HAIRCUT, JANIS, key(3), "10:00", 45);
    seedBooking("m2", "cb", HAIRCUT, MARIS, key(3), "11:00", 45);
    seedBooking("m3", "ca", COLOUR, MARIS, key(10), "12:00", 90);

    const { container } = await renderBookings({ month: key(1).slice(0, 7) });

    // The header: the month label and the month's total confirmed bookings.
    expect(screen.getByRole("heading", { name: "Bookings" })).toBeTruthy();
    expect(container.querySelector(".bk-sub")?.textContent).toBe(
      `${monthLabel(year, month)} · 3 confirmed bookings`,
    );

    // The Monday-first grid: the weekday row and the blanks before day 1.
    expect([...container.querySelectorAll(".bk-cal-week span")].map((el) => el.textContent)).toEqual([
      "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun",
    ]);
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const firstDow = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
    const tail = (7 - (firstDow + daysInMonth) % 7) % 7;
    expect(container.querySelectorAll(".bk-blank").length).toBe(firstDow + tail);
    expect(container.querySelectorAll(".bk-cell").length).toBe(daysInMonth);

    // The badges: two on the third, one on the tenth, nothing on a quiet day.
    expect(container.querySelector(`a[href="/admin/bookings?date=${key(3)}"] .bk-count`)?.textContent).toBe("2");
    expect(container.querySelector(`a[href="/admin/bookings?date=${key(10)}"] .bk-dot`)).toBeTruthy();
    expect(container.querySelector(`a[href="/admin/bookings?date=${key(10)}"] .bk-count`)).toBeNull();
    expect(container.querySelector(`a[href="/admin/bookings?date=${key(15)}"] .bk-marks`)).toBeNull();

    // The previous and next month navigation.
    const shift = (delta: number) => {
      const d = new Date(Date.UTC(year, month - 1 + delta, 1));
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    };
    expect(container.querySelector(`a[href="/admin/bookings?month=${shift(-1)}"]`)).toBeTruthy();
    expect(container.querySelector(`a[href="/admin/bookings?month=${shift(1)}"]`)).toBeTruthy();
  });

  it("shows an empty month without a single badge and a zero total", async () => {
    const now = utcIsoToShopLocalInput(new Date().toISOString()).slice(0, 10);
    const [y, m] = now.split("-").map(Number);
    const shown = new Date(Date.UTC(y, m - 1 + 3, 1));
    const monthKey = `${shown.getUTCFullYear()}-${String(shown.getUTCMonth() + 1).padStart(2, "0")}`;

    const { container } = await renderBookings({ month: monthKey });
    expect(container.querySelector(".bk-count")).toBeNull();
    expect(container.querySelector(".bk-dot")).toBeNull();
    expect(container.querySelector(".bk-sub")?.textContent).toContain("0 confirmed bookings");
  });
});

describe("T13 the day view", () => {
  it("shows the timescale, one column per booked specialist, the same-time bookings side by side, and the card contents", async () => {
    const date = futureWorkday();
    seedBooking("d1", "ca", HAIRCUT, JANIS, date, "10:00", 45, "confirmed", "Bring a hat");
    seedBooking("d2", "cb", COLOUR, MARIS, date, "10:00", 90);
    seedBooking("d3", "ca", HAIRCUT, JANIS, date, "12:00", 45);
    // Cancelled: nowhere on this screen.
    seedBooking("d4", "cb", HAIRCUT, JANIS, date, "13:00", 45, "cancelled");

    const { container } = await renderBookings({ date });

    // The header and the back-to-month link.
    expect(container.querySelector(".bk-back")?.getAttribute("href")).toBe(
      `/admin/bookings?month=${date.slice(0, 7)}`,
    );
    expect(container.querySelector(".bk-sub")?.textContent).toBe("3 confirmed bookings");

    // One column per specialist with a confirmed booking, in first-booking order.
    expect([...container.querySelectorAll(".bk-col-name")].map((el) => el.textContent?.trim())).toEqual([
      "Jānis Ozols",
      "Māris Kalniņš",
    ]);

    // The timescale: 09:00 through 18:00.
    const gutter = [...container.querySelectorAll(".bk-gutter span")].map((el) => el.textContent);
    expect(gutter.length).toBe(10);
    expect(gutter[0]).toBe("09:00");
    expect(gutter[9]).toBe("18:00");

    // Three cards, the cancelled booking among them not one.
    const cards = container.querySelectorAll(".bk-card");
    expect(cards.length).toBe(3);
    expect(container.textContent).not.toContain("13:00–13:45");

    // The first card: the time range, the Confirmed mark, the customer,
    // the service, the notes and the two card actions.
    const first = cards[0] as HTMLElement;
    expect(first.textContent).toContain("10:00–10:45");
    expect(first.textContent).toContain("Confirmed");
    expect(first.textContent).toContain("Anna Ozola");
    expect(first.textContent).toContain("Haircut");
    expect(first.textContent).toContain("Bring a hat");
    expect([...first.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Edit", "Cancel"]);

    // Same time, different specialists: side by side, at the same height.
    const cols = container.querySelectorAll(".bk-col");
    const janis = cols[0].querySelectorAll(".bk-card");
    const maris = cols[1].querySelectorAll(".bk-card");
    expect(janis.length).toBe(2);
    expect(maris.length).toBe(1);
    expect((janis[0] as HTMLElement).style.top).toBe((maris[0] as HTMLElement).style.top);
    expect((janis[0] as HTMLElement).style.minHeight).toBe("42px"); // 45 minutes, 1 px per minute
    expect((maris[0] as HTMLElement).style.minHeight).toBe("87px"); // 90 minutes
  });

  it("shows the empty state on a day without bookings, with the single create entry point in the header", async () => {
    const { container } = await renderBookings({ date: futureWorkday() });
    expect(container.textContent).toContain("No bookings on this day yet.");
    // One entry point only: the header's. The empty state carries no button.
    expect(screen.getAllByRole("button", { name: "+ New booking" }).length).toBe(1);
  });
});

describe("T17 the address", () => {
  it("refuses a signed-in customer the Bookings screen with the no-access redirect", async () => {
    const none = { error: null };
    await expect(
      createAccount(none, formData({
        fullName: "Anna Ozola",
        email: "anna@example.com",
        password: "anna1234",
        confirmPassword: "anna1234",
      })),
    ).rejects.toThrow();
    await expect(signIn(none, formData({ email: "anna@example.com", password: "anna1234" }))).rejects.toThrow();
    const session = h.cookieJar.get(SESSION_COOKIE)!;

    const res = proxy(
      new NextRequest("http://localhost/admin/bookings", { headers: { cookie: `${SESSION_COOKIE}=${session}` } }),
    );
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/no-access");
  });
});
