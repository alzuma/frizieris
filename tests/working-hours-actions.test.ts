// @vitest-environment node
// T1-T4 (DEMO-7): the working-hours server actions for the workweek and the
// holidays, proven against a temporary database with a real session cookie
// and a stubbed revalidatePath, the same way the specialist actions are
// tested. T5 (the unavailable-time actions) lives in
// tests/working-hours-unavailable.test.ts and the immediacy proofs (T6,
// T13-T14) in tests/working-hours-immediacy.test.ts, by the plan's 400-cap
// split. The seeded administrator (migration 003) and catalog (migration
// 004) are the data under test.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, closeDb } from "../lib/db";
import {
  saveWorkingWeek,
  createHoliday,
  updateHoliday,
  deleteHoliday,
  createUnavailableTime,
  updateUnavailableTime,
  deleteUnavailableTime,
  type WorkingHoursState,
} from "../lib/working-hours";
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
const NONE: WorkingHoursState = { ok: false, error: null };

// Seeded ids (migrations 003 and 004).
const ADMIN = "c1f8a2b0-6f4d-4e3a-9b2c-7d5e8f0a1b3c"; // the seeded administrator
const JANIS = "5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11";
const MARIS = "5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22";
const EDGARS = "5e6f7a8b-0133-4c6d-8a7e-2c3d4e5f6a33";

let dir: string;

function form(fields: Record<string, string | string[]>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    if (Array.isArray(value)) {
      for (const item of value) data.append(name, item);
    } else {
      data.set(name, value);
    }
  }
  return data;
}

// The week form exactly as the screen sends it: one checkbox and a from and
// a to time per weekday, keyed by the table's day_of_week (0 = Sunday).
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

function weekFor(specialistId: string): Record<number, { start_time: string; end_time: string }> {
  const rows = getDb()
    .prepare("SELECT day_of_week, start_time, end_time FROM WorkingHours WHERE specialist_id = ?")
    .all(specialistId) as { day_of_week: number; start_time: string; end_time: string }[];
  const week: Record<number, { start_time: string; end_time: string }> = {};
  for (const row of rows) week[row.day_of_week] = { start_time: row.start_time, end_time: row.end_time };
  return week;
}

// Every row of the three tables these actions manage, in one comparable string.
function snapshot(): string {
  const db = getDb();
  return JSON.stringify({
    workingHours: db.prepare("SELECT * FROM WorkingHours ORDER BY specialist_id, day_of_week").all(),
    holidays: db.prepare("SELECT * FROM Holiday ORDER BY specialist_id, date, id").all(),
    unavailable: db.prepare("SELECT * FROM UnavailableTime ORDER BY specialist_id, starts_at, id").all(),
  });
}


beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-working-hours-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "fresh.db");
  jar.clear();
  vi.clearAllMocks();
  getDb().prepare(
    "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('cust1', 'cust1@test.local', 'h', 'One', 'customer')",
  ).run();
});

afterEach(() => {
  closeDb();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("saveWorkingWeek", () => {
  it("replaces all seven days: the changed range is stored, the unticked day loses its hours, the other days keep theirs", async () => {
    // T2: given the seeded Mon-Fri 09:00-18:00 week, untick Friday and move
    // Tuesday to 10:00-16:00 - the whole week lands in one step.
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await saveWorkingWeek(
      NONE,
      weekForm(MARIS, {
        1: { works: true, from: "09:00", to: "18:00" },
        2: { works: true, from: "10:00", to: "16:00" },
        3: { works: true, from: "09:00", to: "18:00" },
        4: { works: true, from: "09:00", to: "18:00" },
      }),
    );
    expect(state).toEqual({ ok: true, error: null });

    const week = weekFor(MARIS);
    expect(week[1]).toEqual({ start_time: "09:00", end_time: "18:00" });
    expect(week[2]).toEqual({ start_time: "10:00", end_time: "16:00" });
    expect(week[3]).toEqual({ start_time: "09:00", end_time: "18:00" });
    expect(week[4]).toEqual({ start_time: "09:00", end_time: "18:00" });
    expect(5 in week).toBe(false); // Friday, unticked, no longer offers anything
    expect(6 in week).toBe(false);
    expect(0 in week).toBe(false);

    // The other specialists' weeks are untouched.
    expect(Object.keys(weekFor(JANIS)).sort().map(String)).toEqual(["1", "2", "3", "4", "5"]);
  });

  it("adds a day that did not work before, and clears the whole week when no day is ticked", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const added = await saveWorkingWeek(
      NONE,
      weekForm(EDGARS, {
        1: { works: true, from: "09:00", to: "18:00" },
        6: { works: true, from: "10:00", to: "14:00" },
      }),
    );
    expect(added.ok).toBe(true);
    expect(weekFor(EDGARS)[6]).toEqual({ start_time: "10:00", end_time: "14:00" });

    expect((await saveWorkingWeek(NONE, weekForm(EDGARS, {}))).ok).toBe(true);
    expect(weekFor(EDGARS)).toEqual({});
  });

  it("refuses a ticked day with a missing from or to, storing nothing and leaving the week unchanged", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    for (const day of [
      { works: true, from: "" },
      { works: true, to: "18:00" },
      { works: true, from: "", to: "" },
    ]) {
      const state = await saveWorkingWeek(
        NONE,
        weekForm(JANIS, { 1: { works: true, from: "09:00", to: "18:00" }, 2: day as DayEdit }),
      );
      expect(state).toEqual({ ok: false, error: "Every working day needs both a from and a to time." });
    }
    expect(snapshot()).toBe(before);
    expect(weekFor(JANIS)).toEqual({
      1: { start_time: "09:00", end_time: "18:00" },
      2: { start_time: "09:00", end_time: "18:00" },
      3: { start_time: "09:00", end_time: "18:00" },
      4: { start_time: "09:00", end_time: "18:00" },
      5: { start_time: "09:00", end_time: "18:00" },
    });
  });

  it("refuses a ticked day whose from is not before its to, storing nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    for (const day of [
      { works: true, from: "18:00", to: "09:00" }, // FR3's acceptance
      { works: true, from: "12:00", to: "12:00" },
    ]) {
      const state = await saveWorkingWeek(NONE, weekForm(JANIS, { 3: day as DayEdit }));
      expect(state).toEqual({ ok: false, error: "The from time must be before the to time." });
    }
    expect(snapshot()).toBe(before);
  });

  it("refuses a malformed time on a ticked day as the missing-times refusal", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    const state = await saveWorkingWeek(NONE, weekForm(JANIS, { 1: { works: true, from: "9:0", to: "18:00" } }));
    expect(state).toEqual({ ok: false, error: "Every working day needs both a from and a to time." });
    expect(snapshot()).toBe(before);
  });

  it("refuses an unknown specialist, changing nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    const state = await saveWorkingWeek(NONE, weekForm("no-such-specialist", { 1: { works: true, from: "09:00", to: "18:00" } }));
    expect(state).toEqual({ ok: false, error: "This specialist no longer exists." });
    expect(snapshot()).toBe(before);
  });
});

describe("createHoliday", () => {
  it("stores the date and the name for the selected specialist", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await createHoliday(NONE, form({ specialistId: JANIS, date: "2026-12-24", name: "Christmas Eve" }));
    expect(state).toEqual({ ok: true, error: null });

    const rows = getDb()
      .prepare("SELECT * FROM Holiday WHERE specialist_id = ? ORDER BY id")
      .all(JANIS) as { date: string; name: string; id: string }[];
    // The seeded New Year holiday plus the new one.
    expect(rows.length).toBe(2);
    const added = rows.find((r) => r.date === "2026-12-24");
    expect(added?.name).toBe("Christmas Eve");

    // The other specialists' holidays are untouched.
    expect(
      getDb()
        .prepare("SELECT COUNT(*) AS n FROM Holiday WHERE specialist_id = ?")
        .get(MARIS) as { n: number },
    ).toEqual({ n: 1 });
  });

  it("refuses a missing or malformed date and a missing name, storing nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    for (const date of ["", "not-a-date", "2026-02-30", "2026-13-01"]) {
      const state = await createHoliday(NONE, form({ specialistId: JANIS, date, name: "X" }));
      expect(state).toEqual({ ok: false, error: "Enter a date for the holiday." });
    }
    for (const name of ["", "   "]) {
      const state = await createHoliday(NONE, form({ specialistId: JANIS, date: "2026-12-24", name }));
      expect(state).toEqual({ ok: false, error: "Enter a name for the holiday." });
    }
    expect(snapshot()).toBe(before);
  });

  it("refuses an unknown specialist, storing nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    const state = await createHoliday(NONE, form({ specialistId: "no-such-specialist", date: "2026-12-24", name: "X" }));
    expect(state).toEqual({ ok: false, error: "This specialist no longer exists." });
    expect(snapshot()).toBe(before);
  });
});

describe("updateHoliday", () => {
  it("changes the date and the name of the named holiday only", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const seeded = getDb()
      .prepare("SELECT id FROM Holiday WHERE specialist_id = ?")
      .get(JANIS) as { id: string };
    const state = await updateHoliday(NONE, form({
      holidayId: seeded.id,
      date: "2026-12-31",
      name: "New Year's Eve",
    }));
    expect(state).toEqual({ ok: true, error: null });

    const rows = getDb().prepare("SELECT date, name FROM Holiday WHERE specialist_id = ?").all(JANIS) as {
      date: string;
      name: string;
    }[];
    expect(rows.length).toBe(1);
    expect(rows[0]).toEqual({ date: "2026-12-31", name: "New Year's Eve" });
  });

  it("refuses a missing date or name, changing nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const seeded = getDb().prepare("SELECT id FROM Holiday WHERE specialist_id = ?").get(JANIS) as { id: string };
    const before = snapshot();
    expect(
      await updateHoliday(NONE, form({ holidayId: seeded.id, date: "", name: "X" })),
    ).toEqual({ ok: false, error: "Enter a date for the holiday." });
    expect(
      await updateHoliday(NONE, form({ holidayId: seeded.id, date: "2026-12-31", name: "" })),
    ).toEqual({ ok: false, error: "Enter a name for the holiday." });
    expect(snapshot()).toBe(before);
  });

  it("refuses an unknown holiday, changing nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    const state = await updateHoliday(NONE, form({ holidayId: "no-such-holiday", date: "2026-12-31", name: "X" }));
    expect(state).toEqual({ ok: false, error: "This holiday no longer exists." });
    expect(snapshot()).toBe(before);
  });
});

describe("deleteHoliday", () => {
  it("removes exactly the named holiday", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const seeded = getDb()
      .prepare("SELECT id FROM Holiday WHERE specialist_id = ?")
      .get(MARIS) as { id: string };
    const state = await deleteHoliday(NONE, form({ holidayId: seeded.id }));
    expect(state).toEqual({ ok: true, error: null });

    expect(getDb().prepare("SELECT 1 FROM Holiday WHERE id = ?").get(seeded.id)).toBeUndefined();
    // Jānis's holiday survives.
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM Holiday WHERE specialist_id = ?").get(JANIS) as { n: number }).n).toBe(1);
  });

  it("refuses an unknown holiday, changing nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    const state = await deleteHoliday(NONE, form({ holidayId: "no-such-holiday" }));
    expect(state).toEqual({ ok: false, error: "This holiday no longer exists." });
    expect(snapshot()).toBe(before);
  });
});

describe("T1 the administrator role check", () => {
  it("rejects every operation for a signed-out caller and a customer, changing nothing", async () => {
    for (const session of [undefined, "cust1"]) {
      jar.clear();
      if (session) jar.set(SESSION_COOKIE, session);
      const before = snapshot();

      const week = await saveWorkingWeek(NONE, weekForm(JANIS, { 1: { works: true, from: "09:00", to: "18:00" } }));
      const createdHoliday = await createHoliday(NONE, form({ specialistId: JANIS, date: "2026-12-24", name: "X" }));
      const updatedHoliday = await updateHoliday(NONE, form({ holidayId: "any", date: "2026-12-24", name: "X" }));
      const deletedHoliday = await deleteHoliday(NONE, form({ holidayId: "any" }));
      const createdWindow = await createUnavailableTime(NONE, form({
        specialistId: JANIS, startsAt: "2026-12-20T10:00", endsAt: "2026-12-20T11:00",
      }));
      const updatedWindow = await updateUnavailableTime(NONE, form({
        unavailableId: "any", startsAt: "2026-12-20T10:00", endsAt: "2026-12-20T11:00",
      }));
      const deletedWindow = await deleteUnavailableTime(NONE, form({ unavailableId: "any" }));

      for (const state of [
        week, createdHoliday, updatedHoliday, deletedHoliday, createdWindow, updatedWindow, deletedWindow,
      ]) {
        expect(state.ok).toBe(false);
        expect(state.error).toBe("Only an administrator can manage working hours.");
      }
      expect(snapshot()).toBe(before);
    }
  });
});
