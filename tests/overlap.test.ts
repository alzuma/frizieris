// T4-T6: two confirmed bookings for the same specialist cannot overlap in
// time (FR4); back-to-back bookings (T5) and bookings for different
// specialists (T6) are allowed.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { getDb, closeDb } from "../lib/db";

let dir: string;

function fixtures(db: DatabaseSync): void {
  db.prepare(
    "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('c1', 'c@example.com', 'h', 'Customer', 'customer')",
  ).run();
  db.prepare(
    "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('su1', 's1@example.com', 'h', 'S1', 'administrator')",
  ).run();
  db.prepare(
    "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('su2', 's2@example.com', 'h', 'S2', 'administrator')",
  ).run();
  db.prepare("INSERT INTO Specialist (id, user_id, full_name) VALUES ('sp1', 'su1', 'S1')").run();
  db.prepare("INSERT INTO Specialist (id, user_id, full_name) VALUES ('sp2', 'su2', 'S2')").run();
  db.prepare(
    "INSERT INTO Service (id, name, description, duration_minutes, price_cents) VALUES ('sv1', 'Haircut', 'd', 30, 1000)",
  ).run();
}

function insertBooking(
  db: DatabaseSync,
  id: string,
  specialistId: string,
  startsAt: string,
  endsAt: string,
): void {
  db.prepare(
    "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES (?, 'c1', 'sv1', ?, ?, ?, 'confirmed')",
  ).run(id, specialistId, startsAt, endsAt);
}

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-overlap-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "fresh.db");
});

afterEach(() => {
  closeDb();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("overlapping confirmed bookings", () => {
  it("rejects a confirmed booking that overlaps an existing one for the same specialist", () => {
    const db = getDb();
    fixtures(db);
    insertBooking(db, "b1", "sp1", "2027-01-15T10:00:00Z", "2027-01-15T11:00:00Z");

    expect(() =>
      insertBooking(db, "b2", "sp1", "2027-01-15T10:30:00Z", "2027-01-15T11:30:00Z"),
    ).toThrow();

    const { n } = db
      .prepare("SELECT COUNT(*) AS n FROM Booking WHERE specialist_id = 'sp1'")
      .get() as { n: number };
    expect(n).toBe(1);
    const b1 = db
      .prepare("SELECT * FROM Booking WHERE id = 'b1'")
      .get() as Record<string, string>;
    expect(b1.starts_at).toBe("2027-01-15T10:00:00Z");
    expect(b1.ends_at).toBe("2027-01-15T11:00:00Z");
    expect(b1.status).toBe("confirmed");
  });

  it("allows back-to-back bookings where one ends exactly when the other starts", () => {
    const db = getDb();
    fixtures(db);
    insertBooking(db, "b1", "sp1", "2027-01-15T10:00:00Z", "2027-01-15T11:00:00Z");

    expect(() =>
      insertBooking(db, "b2", "sp1", "2027-01-15T11:00:00Z", "2027-01-15T12:00:00Z"),
    ).not.toThrow();

    const { n } = db
      .prepare("SELECT COUNT(*) AS n FROM Booking WHERE specialist_id = 'sp1'")
      .get() as { n: number };
    expect(n).toBe(2);
  });

  it("allows overlapping bookings for different specialists", () => {
    const db = getDb();
    fixtures(db);
    insertBooking(db, "b1", "sp1", "2027-01-15T10:00:00Z", "2027-01-15T11:00:00Z");

    expect(() =>
      insertBooking(db, "b2", "sp2", "2027-01-15T10:30:00Z", "2027-01-15T11:30:00Z"),
    ).not.toThrow();

    const { n } = db
      .prepare("SELECT COUNT(*) AS n FROM Booking")
      .get() as { n: number };
    expect(n).toBe(2);
  });

  it("rejects an update that reschedules a confirmed booking into an occupied slot", () => {
    const db = getDb();
    fixtures(db);
    insertBooking(db, "b1", "sp1", "2027-01-15T10:00:00Z", "2027-01-15T11:00:00Z");
    insertBooking(db, "b2", "sp1", "2027-01-15T13:00:00Z", "2027-01-15T14:00:00Z");

    expect(() =>
      db.prepare(
        "UPDATE Booking SET starts_at = '2027-01-15T10:30:00Z', ends_at = '2027-01-15T11:30:00Z' WHERE id = 'b2'",
      ).run(),
    ).toThrow();

    const b2 = db
      .prepare("SELECT * FROM Booking WHERE id = 'b2'")
      .get() as Record<string, string>;
    expect(b2.starts_at).toBe("2027-01-15T13:00:00Z");
    expect(b2.ends_at).toBe("2027-01-15T14:00:00Z");
  });

  it("allows re-confirming a cancelled booking in its own slot", () => {
    const db = getDb();
    fixtures(db);
    insertBooking(db, "b1", "sp1", "2027-01-15T10:00:00Z", "2027-01-15T11:00:00Z");

    db.prepare("UPDATE Booking SET status = 'cancelled' WHERE id = 'b1'").run();

    expect(() =>
      db.prepare("UPDATE Booking SET status = 'confirmed' WHERE id = 'b1'").run(),
    ).not.toThrow();

    const { status } = db
      .prepare("SELECT status FROM Booking WHERE id = 'b1'")
      .get() as { status: string };
    expect(status).toBe("confirmed");
  });
});
