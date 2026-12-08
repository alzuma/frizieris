// @vitest-environment node
// FR3: the availability engine, proven against the seeded catalog with an
// injectable "now". Each exclusion in the availability definition - working
// hours, holiday, unavailable window, confirmed booking, full-duration span,
// the today cutoff - plus the window and weekday conventions are separate
// cases. The deterministic cases run on a fixed UTC+2 zone (no DST) so the
// expectations are exact; the final case pins the production default zone and
// the UTC storage without depending on that zone's offset.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, closeDb } from "../lib/db";
import { getAvailability, SHOP_ZONE, type Slot } from "../lib/availability";

let dir: string;

// Seeded ids (migrations/004): Jānis works Monday to Friday 09:00-18:00.
const JANIS = "5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11";
const HAIRCUT = "9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01"; // 45 minutes

// A DST-free UTC+2 zone, so local 09:00 is exactly 07:00 UTC and the expected
// times below are independent of the platform's zone tables.
const ZONE = "Etc/GMT-2";

// Monday 1 June 2026, 08:00 shop time: before opening, so a full Monday is on
// offer and it is "today" (the start of the window).
const NOW = new Date("2026-06-01T08:00:00+02:00");

function slotTimes(days: Record<string, Slot[]>, date: string): string[] {
  return (days[date] ?? []).map((s) => s.time);
}

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-availability-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "fresh.db");
});

afterEach(() => {
  closeDb();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("availability engine", () => {
  it("offers a 45-minute service Monday slots from 09:00 to 17:00 on a 30-minute step, and nothing on the weekend", () => {
    const { days } = getAvailability({ serviceId: HAIRCUT, specialistId: JANIS, now: NOW, zone: ZONE });

    // 09:00 up to the last on-grid start whose 45 minutes still end by 18:00.
    expect(slotTimes(days, "2026-06-01")).toEqual([
      "09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00", "12:30",
      "13:00", "13:30", "14:00", "14:30", "15:00", "15:30", "16:00", "16:30", "17:00",
    ]);
    // Saturday and Sunday have no working-hours row, so they offer nothing.
    expect("2026-06-06" in days).toBe(false);
    expect("2026-06-07" in days).toBe(false);
  });

  it("offers nothing on a day that carries a holiday for the specialist, even inside working hours", () => {
    const db = getDb();
    db.prepare("INSERT INTO Holiday (id, specialist_id, date, name) VALUES ('h-test', ?, '2026-06-08', 'Test')").run(JANIS);

    const { days, holidays } = getAvailability({ serviceId: HAIRCUT, specialistId: JANIS, now: NOW, zone: ZONE });

    expect("2026-06-08" in days).toBe(false);
    expect(holidays).toContain("2026-06-08");
  });

  it("removes exactly the slots that fall inside an unavailable window", () => {
    const db = getDb();
    // Local 10:00-11:00 = 08:00-09:00 UTC at UTC+2.
    db.prepare("INSERT INTO UnavailableTime (id, specialist_id, starts_at, ends_at, reason) VALUES ('u-test', ?, ?, ?, 'Break')")
      .run(JANIS, "2026-06-02T08:00:00Z", "2026-06-02T09:00:00Z");

    const { days } = getAvailability({ serviceId: HAIRCUT, specialistId: JANIS, now: NOW, zone: ZONE });
    const times = slotTimes(days, "2026-06-02");

    // 09:30 (ends 10:15), 10:00 and 10:30 all overlap the window and go; 09:00
    // and 11:00 do not and stay.
    expect(times).not.toContain("09:30");
    expect(times).not.toContain("10:00");
    expect(times).not.toContain("10:30");
    expect(times).toContain("09:00");
    expect(times).toContain("11:00");
  });

  it("offers nothing in a remaining free gap shorter than the service duration", () => {
    const db = getDb();
    // Local 16:00-18:00 = 14:00-16:00 UTC: the last two hours are closed.
    db.prepare("INSERT INTO UnavailableTime (id, specialist_id, starts_at, ends_at, reason) VALUES ('u-tail', ?, ?, ?, 'Closed')")
      .run(JANIS, "2026-06-02T14:00:00Z", "2026-06-02T16:00:00Z");

    const { days } = getAvailability({ serviceId: HAIRCUT, specialistId: JANIS, now: NOW, zone: ZONE });
    const times = slotTimes(days, "2026-06-02");

    // The tail free gap holds no full slot, and the pre-window ones stop at 15:00.
    expect(times).not.toContain("15:30");
    expect(times).not.toContain("16:00");
    expect(times[times.length - 1]).toBe("15:00");
  });

  it("removes the slots that overlap a confirmed booking, but a cancelled booking of the same time removes nothing", () => {
    const db = getDb();
    db.prepare("INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('c-test', 'c@test.local', 'h', 'C', 'customer')").run();
    // Local 12:00-12:45 = 10:00-10:45 UTC.
    db.prepare(
      "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('b-conf', 'c-test', ?, ?, ?, ?, 'confirmed')",
    ).run(HAIRCUT, JANIS, "2026-06-02T10:00:00Z", "2026-06-02T10:45:00Z");

    const { days } = getAvailability({ serviceId: HAIRCUT, specialistId: JANIS, now: NOW, zone: ZONE });
    const times = slotTimes(days, "2026-06-02");
    expect(times).not.toContain("11:30");
    expect(times).not.toContain("12:00");
    expect(times).not.toContain("12:30");
    expect(times).toContain("11:00");
    expect(times).toContain("13:00");

    // Cancel the booking: the slots come back.
    db.prepare("UPDATE Booking SET status = 'cancelled' WHERE id = 'b-conf'").run();
    const again = getAvailability({ serviceId: HAIRCUT, specialistId: JANIS, now: NOW, zone: ZONE });
    expect(slotTimes(again.days, "2026-06-02")).toContain("12:00");
  });

  it("never offers a slot that would end after the closing time, and a service longer than the working day yields no slots", () => {
    const { days } = getAvailability({ serviceId: HAIRCUT, specialistId: JANIS, now: NOW, zone: ZONE });
    const times = slotTimes(days, "2026-06-01");
    // 17:00 is the last; 17:30 would end at 18:15.
    expect(times).not.toContain("17:30");
    expect(times[times.length - 1]).toBe("17:00");

    const db = getDb();
    db.prepare("INSERT INTO Service (id, name, description, duration_minutes, price_cents) VALUES ('sv-big', 'Marathon', 'd', 600, 1)")
      .run();
    const big = getAvailability({ serviceId: "sv-big", specialistId: JANIS, now: NOW, zone: ZONE });
    expect(Object.keys(big.days)).toEqual([]);
  });

  it("drops today's slots earlier than now while leaving tomorrow untouched, and a weekday with no hours row offers nothing", () => {
    // 11:15 shop time on the Monday: slots up to 11:00 are gone for today.
    const noon = new Date("2026-06-01T11:15:00+02:00");
    const { days } = getAvailability({ serviceId: HAIRCUT, specialistId: JANIS, now: noon, zone: ZONE });

    const today = slotTimes(days, "2026-06-01");
    expect(today).not.toContain("09:00");
    expect(today).not.toContain("11:00");
    expect(today).toContain("11:30");
    expect(today[today.length - 1]).toBe("17:00");

    // Tomorrow is untouched by the cutoff.
    expect(slotTimes(days, "2026-06-02")[0]).toBe("09:00");

    // A weekday with no working-hours row (Saturday) offers nothing.
    expect(slotTimes(days, "2026-06-06")).toEqual([]);
  });

  it("runs the window from today through one calendar month ahead inclusive, on a 0=Sunday weekday map", () => {
    const res = getAvailability({ serviceId: HAIRCUT, specialistId: JANIS, now: NOW, zone: ZONE });

    expect(res.from).toBe("2026-06-01");
    expect(res.to).toBe("2026-07-01");

    // The first Monday slot is 09:00 shop time; at UTC+2 the stored start is
    // 07:00 UTC on the same calendar date.
    const first: Slot = res.days["2026-06-01"]![0];
    expect(first.time).toBe("09:00");
    expect(first.startUtc).toBe("2026-06-01T07:00:00.000Z");

    // 0=Sunday mapping: the offerable weekdays of the window are Mon-Fri only.
    for (const key of Object.keys(res.days)) {
      const weekday = new Date(key + "T12:00:00Z").getUTCDay();
      expect(weekday >= 1 && weekday <= 5).toBe(true);
    }
  });

  it("defaults to the Europe/Riga shop zone and stores the start as a UTC instant that maps back to the shop wall clock", () => {
    expect(SHOP_ZONE).toBe("Europe/Riga");

    const res = getAvailability({ serviceId: HAIRCUT, specialistId: JANIS, now: NOW });
    const first: Slot = res.days["2026-06-01"]![0];
    expect(first.time).toBe("09:00");

    // The stored value is a UTC instant (ISO with Z), and reading it back in
    // the shop zone gives the same shop-local wall clock - proven without
    // depending on the zone's numeric offset.
    expect(first.startUtc).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/);
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: SHOP_ZONE,
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(first.startUtc));
    const num = (t: string) => parts.find((p) => p.type === t)?.value;
    expect(`${num("month")}-${num("day")}`).toBe("06-01");
    expect(`${num("hour")}:${num("minute")}`).toBe("09:00");
  });
});
