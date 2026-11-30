// T7: cancelling a booking releases its time slot; a new confirmed booking
// for the same specialist in the same slot succeeds (FR5).
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, closeDb } from "../lib/db";

let dir: string;

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-overlap-cancelled-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "fresh.db");
});

afterEach(() => {
  closeDb();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("cancelled bookings release their slot", () => {
  it("allows a new confirmed booking in the slot of a cancelled one", () => {
    const db = getDb();
    db.prepare(
      "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('c1', 'c@example.com', 'h', 'Customer', 'customer')",
    ).run();
    db.prepare(
      "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('su1', 's1@example.com', 'h', 'S1', 'administrator')",
    ).run();
    db.prepare("INSERT INTO Specialist (id, user_id, full_name) VALUES ('sp1', 'su1', 'S1')").run();
    db.prepare(
      "INSERT INTO Service (id, name, description, duration_minutes, price_cents) VALUES ('sv1', 'Haircut', 'd', 30, 1000)",
    ).run();
    db.prepare(
      "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('b1', 'c1', 'sv1', 'sp1', '2027-01-15T10:00:00Z', '2027-01-15T11:00:00Z', 'confirmed')",
    ).run();

    db.prepare(
      "UPDATE Booking SET status = 'cancelled', cancelled_at = '2027-01-15T09:00:00Z' WHERE id = 'b1'",
    ).run();

    expect(() =>
      db.prepare(
        "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('b2', 'c1', 'sv1', 'sp1', '2027-01-15T10:00:00Z', '2027-01-15T11:00:00Z', 'confirmed')",
      ).run(),
    ).not.toThrow();

    const { n } = db
      .prepare("SELECT COUNT(*) AS n FROM Booking WHERE specialist_id = 'sp1' AND status = 'confirmed'")
      .get() as { n: number };
    expect(n).toBe(1);
  });
});
