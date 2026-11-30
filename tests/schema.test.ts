// T1: on a fresh database, after all migrations run, all eight tables exist
// with the columns, types, primary keys, foreign keys and constraints of the
// approved schema mock (FR1).
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { getDb, closeDb } from "../lib/db";

interface Column {
  name: string;
  type: string;
  pk: 0 | 1;
  notnull: 0 | 1;
}

interface ForeignKey {
  table: string;
  from: string;
  to: string;
}

let dir: string;

function columns(db: DatabaseSync, table: string): Column[] {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Record<string, unknown>[];
  return rows.map((r) => ({
    name: r.name as string,
    type: r.type as string,
    pk: r.pk as 0 | 1,
    notnull: r.notnull as 0 | 1,
  }));
}

// PRAGMA foreign_key_list returns rows in reverse declaration order; sort so
// the comparison does not depend on it.
function foreignKeys(db: DatabaseSync, table: string): ForeignKey[] {
  const rows = db
    .prepare(`PRAGMA foreign_key_list(${table})`)
    .all() as Record<string, unknown>[];
  return rows
    .map((r) => ({
      table: r.table as string,
      from: r.from as string,
      to: r.to as string,
    }))
    .sort((a, b) => a.table.localeCompare(b.table));
}

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-schema-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "fresh.db");
});

afterEach(() => {
  closeDb();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("created schema matches the approved schema mock", () => {
  it("creates exactly the eight tables", () => {
    const rows = getDb()
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all() as { name: string }[];
    expect(rows.map((r) => r.name)).toEqual([
      "Booking",
      "Holiday",
      "Service",
      "ServiceSpecialist",
      "Specialist",
      "UnavailableTime",
      "User",
      "WorkingHours",
      "schema_migrations",
    ]);
  });

  it("User has the mock's fields, types and primary key", () => {
    expect(columns(getDb(), "User")).toEqual([
      { name: "id", type: "TEXT", pk: 1, notnull: 0 },
      { name: "email", type: "TEXT", pk: 0, notnull: 1 },
      { name: "password_hash", type: "TEXT", pk: 0, notnull: 1 },
      { name: "full_name", type: "TEXT", pk: 0, notnull: 1 },
      { name: "phone", type: "TEXT", pk: 0, notnull: 0 },
      { name: "role", type: "TEXT", pk: 0, notnull: 1 },
      { name: "created_at", type: "TEXT", pk: 0, notnull: 1 },
    ]);
  });

  it("Service has the mock's fields, types and primary key", () => {
    expect(columns(getDb(), "Service")).toEqual([
      { name: "id", type: "TEXT", pk: 1, notnull: 0 },
      { name: "name", type: "TEXT", pk: 0, notnull: 1 },
      { name: "description", type: "TEXT", pk: 0, notnull: 1 },
      { name: "duration_minutes", type: "INTEGER", pk: 0, notnull: 1 },
      { name: "price_cents", type: "INTEGER", pk: 0, notnull: 1 },
      { name: "is_active", type: "BOOLEAN", pk: 0, notnull: 1 },
      { name: "created_at", type: "TEXT", pk: 0, notnull: 1 },
    ]);
  });

  it("Specialist has the mock's fields, types and foreign key to User", () => {
    const db = getDb();
    expect(columns(db, "Specialist")).toEqual([
      { name: "id", type: "TEXT", pk: 1, notnull: 0 },
      { name: "user_id", type: "TEXT", pk: 0, notnull: 1 },
      { name: "full_name", type: "TEXT", pk: 0, notnull: 1 },
      { name: "bio", type: "TEXT", pk: 0, notnull: 0 },
      { name: "is_active", type: "BOOLEAN", pk: 0, notnull: 1 },
    ]);
    expect(foreignKeys(db, "Specialist")).toEqual([
      { table: "User", from: "user_id", to: "id" },
    ]);
  });

  it("ServiceSpecialist has the composite primary key and both foreign keys", () => {
    const db = getDb();
    expect(columns(db, "ServiceSpecialist")).toEqual([
      // pk is a 1-based ordinal in table_info: 1 and 2 mark the composite primary key
      { name: "service_id", type: "TEXT", pk: 1, notnull: 1 },
      { name: "specialist_id", type: "TEXT", pk: 2, notnull: 1 },
    ]);
    expect(foreignKeys(db, "ServiceSpecialist")).toEqual([
      { table: "Service", from: "service_id", to: "id" },
      { table: "Specialist", from: "specialist_id", to: "id" },
    ]);
  });

  it("WorkingHours has the mock's fields and the day_of_week range", () => {
    const db = getDb();
    expect(columns(db, "WorkingHours")).toEqual([
      { name: "id", type: "TEXT", pk: 1, notnull: 0 },
      { name: "specialist_id", type: "TEXT", pk: 0, notnull: 1 },
      { name: "day_of_week", type: "INTEGER", pk: 0, notnull: 1 },
      { name: "start_time", type: "TEXT", pk: 0, notnull: 1 },
      { name: "end_time", type: "TEXT", pk: 0, notnull: 1 },
    ]);
    expect(foreignKeys(db, "WorkingHours")).toEqual([
      { table: "Specialist", from: "specialist_id", to: "id" },
    ]);
  });

  it("Holiday has the mock's fields, with an optional label", () => {
    const db = getDb();
    expect(columns(db, "Holiday")).toEqual([
      { name: "id", type: "TEXT", pk: 1, notnull: 0 },
      { name: "specialist_id", type: "TEXT", pk: 0, notnull: 1 },
      { name: "date", type: "TEXT", pk: 0, notnull: 1 },
      { name: "name", type: "TEXT", pk: 0, notnull: 0 },
    ]);
    expect(foreignKeys(db, "Holiday")).toEqual([
      { table: "Specialist", from: "specialist_id", to: "id" },
    ]);
  });

  it("UnavailableTime has the mock's fields", () => {
    const db = getDb();
    expect(columns(db, "UnavailableTime")).toEqual([
      { name: "id", type: "TEXT", pk: 1, notnull: 0 },
      { name: "specialist_id", type: "TEXT", pk: 0, notnull: 1 },
      { name: "starts_at", type: "TEXT", pk: 0, notnull: 1 },
      { name: "ends_at", type: "TEXT", pk: 0, notnull: 1 },
      { name: "reason", type: "TEXT", pk: 0, notnull: 0 },
    ]);
    expect(foreignKeys(db, "UnavailableTime")).toEqual([
      { table: "Specialist", from: "specialist_id", to: "id" },
    ]);
  });

  it("Booking has the mock's fields, three foreign keys and optional notes/cancelled_at", () => {
    const db = getDb();
    expect(columns(db, "Booking")).toEqual([
      { name: "id", type: "TEXT", pk: 1, notnull: 0 },
      { name: "customer_id", type: "TEXT", pk: 0, notnull: 1 },
      { name: "service_id", type: "TEXT", pk: 0, notnull: 1 },
      { name: "specialist_id", type: "TEXT", pk: 0, notnull: 1 },
      { name: "starts_at", type: "TEXT", pk: 0, notnull: 1 },
      { name: "ends_at", type: "TEXT", pk: 0, notnull: 1 },
      { name: "status", type: "TEXT", pk: 0, notnull: 1 },
      { name: "notes", type: "TEXT", pk: 0, notnull: 0 },
      { name: "created_at", type: "TEXT", pk: 0, notnull: 1 },
      { name: "cancelled_at", type: "TEXT", pk: 0, notnull: 0 },
    ]);
    expect(foreignKeys(db, "Booking")).toEqual([
      { table: "Service", from: "service_id", to: "id" },
      { table: "Specialist", from: "specialist_id", to: "id" },
      { table: "User", from: "customer_id", to: "id" },
    ]);
  });

  it("enforces the UNIQUE constraint on User.email", () => {
    const db = getDb();
    db.prepare(
      "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('u1', 'a@example.com', 'h', 'A', 'customer')",
    ).run();
    expect(() =>
      db.prepare(
        "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('u2', 'a@example.com', 'h', 'B', 'customer')",
      ).run(),
    ).toThrow();
  });

  it("enforces the composite primary key on ServiceSpecialist", () => {
    const db = getDb();
    db.prepare(
      "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('u1', 's@example.com', 'h', 'S', 'administrator')",
    ).run();
    db.prepare(
      "INSERT INTO Specialist (id, user_id, full_name) VALUES ('sp1', 'u1', 'S')",
    ).run();
    db.prepare(
      "INSERT INTO Service (id, name, description, duration_minutes, price_cents) VALUES ('sv1', 'Haircut', 'd', 30, 1000)",
    ).run();
    db.prepare(
      "INSERT INTO ServiceSpecialist (service_id, specialist_id) VALUES ('sv1', 'sp1')",
    ).run();
    expect(() =>
      db.prepare(
        "INSERT INTO ServiceSpecialist (service_id, specialist_id) VALUES ('sv1', 'sp1')",
      ).run(),
    ).toThrow();
  });

  it("rejects rows that violate the CHECK constraints", () => {
    const db = getDb();
    db.prepare(
      "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('u1', 'x@example.com', 'h', 'X', 'customer')",
    ).run();
    db.prepare(
      "INSERT INTO Specialist (id, user_id, full_name) VALUES ('sp1', 'u1', 'S')",
    ).run();
    db.prepare(
      "INSERT INTO Service (id, name, description, duration_minutes, price_cents) VALUES ('sv1', 'Haircut', 'd', 30, 1000)",
    ).run();
    expect(() =>
      db.prepare(
        "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('u2', 'y@example.com', 'h', 'Y', 'manager')",
      ).run(),
    ).toThrow();
    expect(() =>
      db.prepare(
        "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('b1', 'u1', 'sv1', 'sp1', '2027-01-15T10:00:00Z', '2027-01-15T11:00:00Z', 'booked')",
      ).run(),
    ).toThrow();
    expect(() =>
      db.prepare(
        "INSERT INTO WorkingHours (id, specialist_id, day_of_week, start_time, end_time) VALUES ('wh1', 'sp1', 7, '09:00', '18:00')",
      ).run(),
    ).toThrow();
  });

  it("rejects a booking whose ends_at is not after its starts_at", () => {
    const db = getDb();
    db.prepare(
      "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('u1', 'x@example.com', 'h', 'X', 'customer')",
    ).run();
    db.prepare(
      "INSERT INTO Service (id, name, description, duration_minutes, price_cents) VALUES ('sv1', 'Haircut', 'd', 30, 1000)",
    ).run();
    db.prepare(
      "INSERT INTO Specialist (id, user_id, full_name) VALUES ('sp1', 'u1', 'S')",
    ).run();
    expect(() =>
      db.prepare(
        "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('b1', 'u1', 'sv1', 'sp1', '2027-01-15T11:00:00Z', '2027-01-15T10:00:00Z', 'confirmed')",
      ).run(),
    ).toThrow();
  });

  it("rejects a foreign key to a row that does not exist", () => {
    const db = getDb();
    expect(() =>
      db.prepare(
        "INSERT INTO Specialist (id, user_id, full_name) VALUES ('sp1', 'missing-user', 'S')",
      ).run(),
    ).toThrow();
  });
});
