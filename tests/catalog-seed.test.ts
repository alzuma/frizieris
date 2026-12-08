// FR8: on a fresh, migrated database the mock catalog exists - six active
// services, three specialist accounts (customer), three active specialists
// linked to those accounts, the mock's associations, Monday-to-Friday working
// hours, one sample holiday per specialist on 1 January of the coming year -
// and the seeded administrator from 003 survives.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, closeDb } from "../lib/db";
import { verifyPassword } from "../lib/password";

let dir: string;

const SERVICES = [
  { id: "9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01", name: "Haircut", dur: 45, price: 1800 },
  { id: "9a1b2c3d-0002-4a6b-8c7d-0a1b2c3d4e02", name: "Beard trim", dur: 20, price: 1000 },
  { id: "9a1b2c3d-0003-4a6b-8c7d-0a1b2c3d4e03", name: "Haircut + beard", dur: 65, price: 2500 },
  { id: "9a1b2c3d-0004-4a6b-8c7d-0a1b2c3d4e04", name: "Colour", dur: 90, price: 5500 },
  { id: "9a1b2c3d-0005-4a6b-8c7d-0a1b2c3d4e05", name: "Kids haircut", dur: 30, price: 1200 },
  { id: "9a1b2c3d-0006-4a6b-8c7d-0a1b2c3d4e06", name: "Styling / blow-dry", dur: 30, price: 2000 },
];

const SPECIALISTS = [
  { id: "5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11", user: "7c8d9e0f-0011-4b5c-9a6d-1b2c3d4e5f11", name: "Jānis Ozols" },
  { id: "5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22", user: "7c8d9e0f-0022-4b5c-9a6d-1b2c3d4e5f22", name: "Māris Kalniņš" },
  { id: "5e6f7a8b-0133-4c6d-8a7e-2c3d4e5f6a33", user: "7c8d9e0f-0033-4b5c-9a6d-1b2c3d4e5f33", name: "Edgars Liepa" },
];

// The associations exactly as the mock: service index per specialist.
const ASSOCIATIONS: Record<string, number[]> = {
  "5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11": [0, 1, 2, 5], // haircut, beard, combo, styling
  "5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22": [0, 1, 3, 5], // haircut, beard, colour, styling
  "5e6f7a8b-0133-4c6d-8a7e-2c3d4e5f6a33": [0, 4, 1], // haircut, kids, beard
};

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-catalog-seed-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "fresh.db");
});

afterEach(() => {
  closeDb();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("catalog seed", () => {
  it("seeds the six active services with the mock's names, durations and prices", () => {
    const db = getDb();
    const rows = db
      .prepare("SELECT id, name, duration_minutes, price_cents, is_active FROM Service ORDER BY name")
      .all() as { id: string; name: string; duration_minutes: number; price_cents: number; is_active: number }[];

    expect(rows.length).toBe(6);
    for (const svc of SERVICES) {
      const row = rows.find((r) => r.name === svc.name);
      expect(row).toBeTruthy();
      expect(row!.id).toBe(svc.id);
      expect(row!.duration_minutes).toBe(svc.dur);
      expect(row!.price_cents).toBe(svc.price);
      expect(row!.is_active).toBe(1);
    }
  });

  it("seeds three specialist accounts with the customer role whose passwords verify", () => {
    const db = getDb();
    for (const spec of SPECIALISTS) {
      const user = db
        .prepare("SELECT role, full_name, password_hash FROM User WHERE id = ?")
        .get(spec.user) as { role: string; full_name: string; password_hash: string };
      expect(user.role).toBe("customer");
      // The accounts carry a real scrypt hash, not plaintext.
      expect(user.password_hash.startsWith("scrypt$")).toBe(true);
      expect(verifyPassword("frizieris", user.password_hash)).toBe(true);
    }
  });

  it("seeds the three active specialists, each linked to one of those accounts", () => {
    const db = getDb();
    for (const spec of SPECIALISTS) {
      const row = db
        .prepare("SELECT id, user_id, full_name, is_active FROM Specialist WHERE id = ?")
        .get(spec.id) as { id: string; user_id: string; full_name: string; is_active: number };
      expect(row.user_id).toBe(spec.user);
      expect(row.full_name).toBe(spec.name);
      expect(row.is_active).toBe(1);
    }
  });

  it("seeds the mock's service-to-specialist associations, no more and no less", () => {
    const db = getDb();
    const rows = db
      .prepare("SELECT service_id, specialist_id FROM ServiceSpecialist")
      .all() as { service_id: string; specialist_id: string }[];

    expect(rows.length).toBe(11);
    for (const spec of SPECIALISTS) {
      const expected = ASSOCIATIONS[spec.id]
        .map((idx) => SERVICES[idx].id)
        .sort();
      const actual = rows
        .filter((r) => r.specialist_id === spec.id)
        .map((r) => r.service_id)
        .sort();
      expect(actual).toEqual(expected);
    }
  });

  it("seeds Monday-to-Friday 09:00-18:00 working hours for each specialist", () => {
    const db = getDb();
    for (const spec of SPECIALISTS) {
      const rows = db
        .prepare("SELECT day_of_week, start_time, end_time FROM WorkingHours WHERE specialist_id = ? ORDER BY day_of_week")
        .all(spec.id) as { day_of_week: number; start_time: string; end_time: string }[];
      expect(rows).toEqual(
        [1, 2, 3, 4, 5].map((dow) => ({ day_of_week: dow, start_time: "09:00", end_time: "18:00" })),
      );
    }
  });

  it("seeds one holiday per specialist on 1 January of the coming year", () => {
    const db = getDb();
    const expected = String(new Date().getUTCFullYear() + 1) + "-01-01";
    for (const spec of SPECIALISTS) {
      const rows = db
        .prepare("SELECT date, name FROM Holiday WHERE specialist_id = ?")
        .all(spec.id) as { date: string; name: string }[];
      expect(rows.length).toBe(1);
      expect(rows[0].date).toBe(expected);
      expect(rows[0].name).toBe("New Year");
    }
  });

  it("leaves the seeded administrator from 003 intact and signing in", () => {
    const db = getDb();
    const admin = db
      .prepare("SELECT id, email, role, password_hash FROM User WHERE email = 'kristaps@example.com'")
      .get() as { id: string; role: string; password_hash: string };
    expect(admin.role).toBe("administrator");
    expect(verifyPassword("kristaps", admin.password_hash)).toBe(true);
  });
});
