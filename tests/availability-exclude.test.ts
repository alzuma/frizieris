// @vitest-environment node
// DEMO-8, P1: the availability engine's excludeBookingId option - the
// administrator's edit modal must keep the edited booking's own time
// offered while every other confirmed booking still blocks its slots.
// Without the option the booking removes its own slots, as the delivered
// engine tests already prove.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, closeDb } from "../lib/db";
import { getAvailability, type Slot } from "../lib/availability";

let dir: string;

// Seeded ids (migrations/004): Jānis works Monday to Friday 09:00-18:00.
const JANIS = "5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11";
const HAIRCUT = "9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01"; // 45 minutes

// A DST-free UTC+2 zone, so the expectations are exact: local 12:00 is
// 10:00 UTC.
const ZONE = "Etc/GMT-2";
const NOW = new Date("2026-06-01T08:00:00+02:00");

function slotTimes(days: Record<string, Slot[]>, date: string): string[] {
  return (days[date] ?? []).map((s) => s.time);
}

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-availability-exclude-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "fresh.db");
});

afterEach(() => {
  closeDb();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("getAvailability excludeBookingId", () => {
  it("excludes a confirmed booking's slots, and the same call with excludeBookingId offers that slot again while still excluding the other booking", () => {
    const db = getDb();
    db.prepare(
      "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('c-ex', 'c-ex@test.local', 'h', 'C', 'customer')",
    ).run();
    // The edited booking, local 12:00-12:45 = 10:00-10:45 UTC on Tuesday.
    db.prepare(
      "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('b-own', 'c-ex', ?, ?, ?, ?, 'confirmed')",
    ).run(HAIRCUT, JANIS, "2026-06-02T10:00:00Z", "2026-06-02T10:45:00Z");
    // A different customer's booking, local 14:00-14:45 = 12:00-12:45 UTC.
    db.prepare(
      "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('b-other', 'c-ex', ?, ?, ?, ?, 'confirmed')",
    ).run(HAIRCUT, JANIS, "2026-06-02T12:00:00Z", "2026-06-02T12:45:00Z");

    // Without the option, both bookings block their slots.
    const baseline = getAvailability({ serviceId: HAIRCUT, specialistId: JANIS, now: NOW, zone: ZONE });
    expect(slotTimes(baseline.days, "2026-06-02")).not.toContain("12:00");
    expect(slotTimes(baseline.days, "2026-06-02")).not.toContain("14:00");

    // Excluding the edited booking offers its own slots back - 12:00 and
    // 12:30, which 12:00-12:45 had removed - but the other booking still
    // blocks 14:00 and 14:30.
    const excluded = getAvailability({
      serviceId: HAIRCUT,
      specialistId: JANIS,
      now: NOW,
      zone: ZONE,
      excludeBookingId: "b-own",
    });
    const times = slotTimes(excluded.days, "2026-06-02");
    expect(times).toContain("12:00");
    expect(times).toContain("12:30");
    expect(times).not.toContain("14:00");
    expect(times).not.toContain("14:30");
    expect(times).toContain("15:00");

    // Excluding an unknown id changes nothing: both bookings still block.
    const unknown = getAvailability({
      serviceId: HAIRCUT,
      specialistId: JANIS,
      now: NOW,
      zone: ZONE,
      excludeBookingId: "no-such-booking",
    });
    expect(slotTimes(unknown.days, "2026-06-02")).not.toContain("12:00");
    expect(slotTimes(unknown.days, "2026-06-02")).not.toContain("14:00");
  });
});
