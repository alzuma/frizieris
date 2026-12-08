// @vitest-environment node
// FR4 / FR5: the booking and cancellation server actions, proven against a
// temporary database with a real session cookie and a stubbed revalidatePath.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, closeDb } from "../lib/db";
import { createBooking, cancelBooking } from "../lib/bookings";
import { SESSION_COOKIE } from "../lib/session";

vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => {
        const value = jar.get(name);
        return value === undefined ? undefined : { name, value };
      },
      set: (name: string, value: string) => {
        jar.set(name, value);
      },
      delete: (name: string) => {
        jar.delete(name);
      },
      has: (name: string) => jar.has(name),
    }),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const jar = new Map<string, string>();

// Seeded ids (migrations/004).
const JANIS = "5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11";
const HAIRCUT = "9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01"; // 45 minutes
const COLOUR = "9a1b2c3d-0004-4a6b-8c7d-0a1b2c3d4e04"; // not offered by Jānis

let dir: string;

const DAY = 86_400_000;
function inDays(days: number, extraMs = 0): string {
  return new Date(Date.now() + days * DAY + extraMs).toISOString();
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-booking-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "fresh.db");
  jar.clear();
  const db = getDb();
  db.prepare(
    "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('cust1', 'cust1@test.local', 'h', 'One', 'customer')",
  ).run();
  db.prepare(
    "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('cust2', 'cust2@test.local', 'h', 'Two', 'customer')",
  ).run();
});

afterEach(() => {
  closeDb();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("createBooking", () => {
  it("books a confirmed appointment for the signed-in customer with the service, specialist and computed end", async () => {
    jar.set(SESSION_COOKIE, "cust1");
    const startUtc = inDays(7);

    const state = await createBooking({ ok: false, error: null }, form({ serviceId: HAIRCUT, specialistId: JANIS, startUtc }));
    expect(state).toEqual({ ok: true, error: null });

    const row = getDb()
      .prepare("SELECT customer_id, service_id, specialist_id, starts_at, ends_at, status FROM Booking")
      .get() as Record<string, string>;
    expect(row.customer_id).toBe("cust1");
    expect(row.service_id).toBe(HAIRCUT);
    expect(row.specialist_id).toBe(JANIS);
    expect(row.status).toBe("confirmed");
    expect(row.starts_at).toBe(new Date(Date.parse(startUtc)).toISOString());
    expect(row.ends_at).toBe(new Date(Date.parse(startUtc) + 45 * 60_000).toISOString());
  });

  it("refuses a slot that someone else booked in the same moment, and writes nothing", async () => {
    const db = getDb();
    const t = inDays(7);
    db.prepare(
      "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('b1', 'cust2', ?, ?, ?, ?, 'confirmed')",
    ).run(HAIRCUT, JANIS, t, new Date(Date.parse(t) + 45 * 60_000).toISOString());

    jar.set(SESSION_COOKIE, "cust1");
    const state = await createBooking(
      { ok: false, error: null },
      form({ serviceId: HAIRCUT, specialistId: JANIS, startUtc: new Date(Date.parse(t) + 15 * 60_000).toISOString() }),
    );
    expect(state.ok).toBe(false);
    expect(state.error).toBeTruthy();

    const { n } = db.prepare("SELECT COUNT(*) AS n FROM Booking WHERE specialist_id = ?").get(JANIS) as { n: number };
    expect(n).toBe(1); // the second, overlapping booking was not written
  });

  it("refuses a specialist who does not offer the requested service", async () => {
    jar.set(SESSION_COOKIE, "cust1");
    const state = await createBooking(
      { ok: false, error: null },
      form({ serviceId: COLOUR, specialistId: JANIS, startUtc: inDays(7) }),
    );
    expect(state.ok).toBe(false);
    expect(state.error).toBeTruthy();
    const { n } = getDb().prepare("SELECT COUNT(*) AS n FROM Booking").get() as { n: number };
    expect(n).toBe(0);
  });

  it("refuses a signed-out visitor and a past slot", async () => {
    const signedOut = await createBooking({ ok: false, error: null }, form({ serviceId: HAIRCUT, specialistId: JANIS, startUtc: inDays(7) }));
    expect(signedOut.ok).toBe(false);
    expect(signedOut.error).toBeTruthy();

    jar.set(SESSION_COOKIE, "cust1");
    const past = await createBooking({ ok: false, error: null }, form({ serviceId: HAIRCUT, specialistId: JANIS, startUtc: inDays(-1) }));
    expect(past.ok).toBe(false);
    expect(past.error).toBeTruthy();
  });
});

describe("cancelBooking", () => {
  it("cancels a future booking of the signed-in customer and stamps cancelled_at", async () => {
    const db = getDb();
    const t = inDays(7);
    db.prepare(
      "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('b1', 'cust1', ?, ?, ?, ?, 'confirmed')",
    ).run(HAIRCUT, JANIS, t, new Date(Date.parse(t) + 45 * 60_000).toISOString());
    jar.set(SESSION_COOKIE, "cust1");

    const state = await cancelBooking({ ok: false, error: null }, form({ bookingId: "b1" }));
    expect(state).toEqual({ ok: true, error: null });

    const row = db.prepare("SELECT status, cancelled_at FROM Booking WHERE id = 'b1'").get() as { status: string; cancelled_at: string | null };
    expect(row.status).toBe("cancelled");
    expect(row.cancelled_at).toBeTruthy();
  });

  it("refuses a booking that belongs to someone else, one already cancelled, and one that has started", async () => {
    const db = getDb();
    const t = inDays(7);
    db.prepare(
      "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('mine', 'cust1', ?, ?, ?, ?, 'confirmed')",
    ).run(HAIRCUT, JANIS, t, new Date(Date.parse(t) + 45 * 60_000).toISOString());
    db.prepare(
      "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('past', 'cust1', ?, ?, ?, ?, 'confirmed')",
    ).run(HAIRCUT, JANIS, inDays(-2), inDays(-1));

    // Another customer's booking, signed in as cust2.
    db.prepare(
      "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('other', 'cust1', ?, ?, ?, ?, 'confirmed')",
    ).run(HAIRCUT, JANIS, inDays(9), inDays(10));

    jar.set(SESSION_COOKIE, "cust2");
    const notOwn = await cancelBooking({ ok: false, error: null }, form({ bookingId: "mine" }));
    expect(notOwn.ok).toBe(false);

    jar.set(SESSION_COOKIE, "cust1");
    await cancelBooking({ ok: false, error: null }, form({ bookingId: "other" }));
    const twice = await cancelBooking({ ok: false, error: null }, form({ bookingId: "other" }));
    expect(twice.ok).toBe(false);

    const started = await cancelBooking({ ok: false, error: null }, form({ bookingId: "past" }));
    expect(started.ok).toBe(false);
  });
});
