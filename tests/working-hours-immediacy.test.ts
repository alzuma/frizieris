// @vitest-environment node
// T6, T13-T14 (DEMO-7): the immediacy proofs of the working-hours
// configuration, split from the action tests by the plan's 400-cap rule.
// T6: after every successful write - the week, each holiday and unavailable
// time operation - the shared catalog revalidation runs with the
// working-hours path in its list, which is what makes the customer calendar
// track the configuration. T13-T14: a saved holiday, an unavailable window
// and an unticked weekday change the delivered availability computation's
// output exactly as the spec's acceptance states, asserted through the
// existing entry point with no new availability logic.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  saveWorkingWeek,
  createHoliday,
  updateHoliday,
  deleteHoliday,
  createUnavailableTime,
  updateUnavailableTime,
  deleteUnavailableTime,
} from "../lib/working-hours";
import { getDb, closeDb } from "../lib/db";
import { getAvailability, SHOP_ZONE, type Slot } from "../lib/availability";
import { shopLocalToUtcIso } from "../lib/shop-time";
import { revalidatePath } from "next/cache";
import { SESSION_COOKIE } from "../lib/session";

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

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

// The shared screen set the revalidation runs with, the working-hours path
// among them - the same set the catalog revalidation pins for every
// configuration write. DEMO-8 adds the admin bookings screen to it.
const REVALIDATED = [
  "/admin/bookings",
  "/admin/services",
  "/admin/specialists",
  "/admin/working-hours",
  "/book",
  "/bookings",
  "/services",
];

// Seeded ids (migrations 003 and 004): the administrator's session cookie
// and the two services the calendar proofs book.
const jar = h.cookieJar;
const NONE = { ok: false, error: null };
const ADMIN = "c1f8a2b0-6f4d-4e3a-9b2c-7d5e8f0a1b3c";
const JANIS = "5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11";
const MARIS = "5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22";
const HAIRCUT = "9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01";
const BEARD = "9a1b2c3d-0002-4a6b-8c7d-0a1b2c3d4e02";

let dir: string;

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

// The week form exactly as the screen sends it: one checkbox and a from and
// a to time per weekday, keyed by the table's day_of_week (0 = Sunday). An
// unticked day sends no checkbox field, like a real form does.
type DayEdit = { works?: boolean; from?: string; to?: string };
function weekForm(specialistId: string, days: Record<number, DayEdit>): FormData {
  const data = new FormData();
  data.set("specialistId", specialistId);
  for (let dow = 0; dow <= 6; dow += 1) {
    const day = days[dow] ?? {};
    if (day.works) data.set(`works-${dow}`, "on");
    if (day.from !== undefined) data.set(`from-${dow}`, day.from);
    if (day.to !== undefined) data.set(`to-${dow}`, day.to);
  }
  return data;
}

function revalidatedPaths(): string[] {
  return vi.mocked(revalidatePath).mock.calls.map((call) => String(call[0]));
}

// The offered start times of one day, in the engine's order.
function slotTimes(days: Record<string, Slot[]>, key: string): string[] {
  return (days[key] ?? []).map((slot) => slot.time);
}

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-working-hours-immediacy-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "immediacy.db");
  jar.clear();
});

afterEach(() => {
  closeDb();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("T6 the revalidation", () => {
  it("runs the shared screen set, including the working-hours path, after every successful write", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const check = () => expect([...revalidatedPaths()].sort()).toEqual(REVALIDATED);

    vi.mocked(revalidatePath).mockClear();
    expect(
      (await saveWorkingWeek(NONE, weekForm(MARIS, { 2: { works: true, from: "10:00", to: "16:00" } }))).ok,
    ).toBe(true);
    check();

    vi.mocked(revalidatePath).mockClear();
    expect(
      (await createHoliday(NONE, form({ specialistId: MARIS, date: "2027-03-01", name: "Spring" }))).ok,
    ).toBe(true);
    check();

    const holidayId = (
      getDb()
        .prepare("SELECT id FROM Holiday WHERE specialist_id = ? AND date = '2027-03-01'")
        .get(MARIS) as { id: string }
    ).id;
    vi.mocked(revalidatePath).mockClear();
    expect((await updateHoliday(NONE, form({ holidayId, date: "2027-03-02", name: "Spring" }))).ok).toBe(true);
    check();

    vi.mocked(revalidatePath).mockClear();
    expect((await deleteHoliday(NONE, form({ holidayId }))).ok).toBe(true);
    check();

    vi.mocked(revalidatePath).mockClear();
    const windowCreated = await createUnavailableTime(NONE, form({
      specialistId: MARIS, startsAt: "2027-04-01T09:00", endsAt: "2027-04-01T10:00",
    }));
    expect(windowCreated.ok).toBe(true);
    check();

    const unavailableId = (
      getDb()
        .prepare("SELECT id FROM UnavailableTime WHERE specialist_id = ?")
        .get(MARIS) as { id: string }
    ).id;
    vi.mocked(revalidatePath).mockClear();
    const windowUpdated = await updateUnavailableTime(NONE, form({
      unavailableId, startsAt: "2027-04-02T09:00", endsAt: "2027-04-02T10:00", reason: "X",
    }));
    expect(windowUpdated.ok).toBe(true);
    check();

    vi.mocked(revalidatePath).mockClear();
    expect((await deleteUnavailableTime(NONE, form({ unavailableId }))).ok).toBe(true);
    check();
  });
});

describe("T13-T14 the calendar effects of saved configuration", () => {
  it("offers nothing on the holiday or the unticked weekday, only the times around the window, and a confirmed booking removes its own slot", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    // Wednesday 2026-06-03 09:00-12:00 is the only working day.
    expect(
      (await saveWorkingWeek(NONE, weekForm(JANIS, { 3: { works: true, from: "09:00", to: "12:00" } }))).ok,
    ).toBe(true);
    // The following Thursday is a saved holiday.
    expect(
      (await createHoliday(NONE, form({ specialistId: JANIS, date: "2026-06-04", name: "Thursday closed" }))).ok,
    ).toBe(true);
    // A window in the middle of Wednesday, sent as the form's local times.
    const windowSaved = await createUnavailableTime(NONE, form({
      specialistId: JANIS, startsAt: "2026-06-03T10:30", endsAt: "2026-06-03T11:30", reason: "Break",
    }));
    expect(windowSaved.ok).toBe(true);

    // Monday 2026-06-01, before opening: a full window starts here.
    const now = new Date(shopLocalToUtcIso("2026-06-01T08:00") as string);
    const { days, holidays } = getAvailability({ serviceId: HAIRCUT, specialistId: JANIS, now, zone: SHOP_ZONE });

    // The unticked weekday offers nothing, like the weekend.
    expect(days["2026-06-01"]).toBeUndefined();
    expect(days["2026-06-06"]).toBeUndefined();
    // The holiday is marked and offers nothing.
    expect(holidays).toContain("2026-06-04");
    expect(days["2026-06-04"]).toBeUndefined();
    // Wednesday: nothing after 12:00, nothing inside the 10:30-11:30 window.
    expect(slotTimes(days, "2026-06-03")).toEqual(["09:00", "09:30"]);

    // A confirmed booking removes its own slot independently of the
    // configuration: 09:00-09:20 takes the 09:00 start, nothing else.
    getDb().prepare(
      "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('c-test', 'c@test.local', 'h', 'C', 'customer')",
    ).run();
    getDb()
      .prepare(
        "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('b-wh', 'c-test', ?, ?, ?, ?, 'confirmed')",
      )
      .run(BEARD, JANIS, shopLocalToUtcIso("2026-06-03T09:00") as string, shopLocalToUtcIso("2026-06-03T09:20") as string);

    const again = getAvailability({ serviceId: HAIRCUT, specialistId: JANIS, now, zone: SHOP_ZONE });
    expect(slotTimes(again.days, "2026-06-03")).toEqual(["09:30"]);
  });
});
