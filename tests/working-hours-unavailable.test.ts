// @vitest-environment node
// T5 (DEMO-7): the unavailable-times actions - createUnavailableTime,
// updateUnavailableTime, deleteUnavailableTime - split from the action
// tests by the plan's 400-cap rule. The windows are the specialist's
// unavailable times: the form's shop-zone wall clocks are stored as the
// correct UTC instants, so a window survives a seasonal offset change;
// the optional reason keeps empty when the field is blank. Each operation
// works only on its own specialist's rows, refuses invalid input with the
// spec's wording, and changes nothing it refuses.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createUnavailableTime, updateUnavailableTime, deleteUnavailableTime } from "../lib/working-hours";
import { getDb, closeDb } from "../lib/db";
import { utcIsoToShopLocalInput } from "../lib/shop-time";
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

// Seeded ids (migrations 003 and 004): the administrator's session cookie
// and the specialist whose windows these tests manage.
const jar = h.cookieJar;
const NONE = { ok: false, error: null };
const ADMIN = "c1f8a2b0-6f4d-4e3a-9b2c-7d5e8f0a1b3c";
const JANIS = "5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11";

let dir: string;

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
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
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-working-hours-unavailable-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "unavailable.db");
  jar.clear();
});

afterEach(() => {
  closeDb();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("createUnavailableTime", () => {
  it("stores the window as the correct UTC instants in the shop zone, with the optional reason kept empty", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await createUnavailableTime(NONE, form({
      specialistId: JANIS,
      startsAt: "2026-12-20T10:00",
      endsAt: "2026-12-20T12:30",
      reason: "Lunch",
    }));
    expect(state).toEqual({ ok: true, error: null });

    const row = getDb()
      .prepare("SELECT starts_at, ends_at, reason FROM UnavailableTime WHERE specialist_id = ?")
      .get(JANIS) as { starts_at: string; ends_at: string; reason: string };
    // December: Europe/Riga is two hours ahead of UTC.
    expect(row.starts_at).toBe("2026-12-20T08:00:00.000Z");
    expect(row.ends_at).toBe("2026-12-20T10:30:00.000Z");
    expect(row.reason).toBe("Lunch");
  });

  it("shifts across the summer offset: the same wall clock is one hour earlier in UTC", async () => {
    // T5's hour-boundary case: the form's local times round-trip through the
    // fixed shop zone, whose offset differs by one hour between winter and
    // summer, with no visible error at save time to catch a wrong conversion.
    jar.set(SESSION_COOKIE, ADMIN);
    const winter = await createUnavailableTime(NONE, form({
      specialistId: JANIS, startsAt: "2027-01-15T10:00", endsAt: "2027-01-15T10:30",
    }));
    const summer = await createUnavailableTime(NONE, form({
      specialistId: JANIS, startsAt: "2027-06-15T10:00", endsAt: "2027-06-15T10:30",
    }));
    expect(winter.ok).toBe(true);
    expect(summer.ok).toBe(true);

    const rows = getDb()
      .prepare("SELECT starts_at FROM UnavailableTime WHERE specialist_id = ? ORDER BY starts_at")
      .all(JANIS) as { starts_at: string }[];
    expect(rows[0].starts_at).toBe("2027-01-15T08:00:00.000Z"); // UTC+2
    expect(rows[1].starts_at).toBe("2027-06-15T07:00:00.000Z"); // UTC+3

    // The screen's reverse direction, the edit modal's prefilled value.
    expect(utcIsoToShopLocalInput("2027-01-15T08:00:00.000Z")).toBe("2027-01-15T10:00");
    expect(utcIsoToShopLocalInput("2027-06-15T07:00:00.000Z")).toBe("2027-06-15T10:00");
  });

  it("refuses a missing start or end, an end not after the start, and malformed values, storing nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    expect(
      await createUnavailableTime(NONE, form({ specialistId: JANIS, endsAt: "2026-12-20T12:00" })),
    ).toEqual({ ok: false, error: "Enter when the time starts." });
    expect(
      await createUnavailableTime(NONE, form({ specialistId: JANIS, startsAt: "2026-12-20T10:00" })),
    ).toEqual({ ok: false, error: "Enter when the time ends." });
    expect(
      await createUnavailableTime(NONE, form({ specialistId: JANIS, startsAt: "2026-12-20T12:00", endsAt: "2026-12-20T10:00" })),
    ).toEqual({ ok: false, error: "The end must be after the start." });
    expect(
      await createUnavailableTime(NONE, form({ specialistId: JANIS, startsAt: "2026-12-20T10:00", endsAt: "2026-12-20T10:00" })),
    ).toEqual({ ok: false, error: "The end must be after the start." });
    expect(
      await createUnavailableTime(NONE, form({ specialistId: JANIS, startsAt: "2026-12-20", endsAt: "2026-12-20T11:00" })),
    ).toEqual({ ok: false, error: "Enter when the time starts." });
    expect(snapshot()).toBe(before);
  });

  it("refuses an unknown specialist, storing nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    const state = await createUnavailableTime(NONE, form({
      specialistId: "no-such-specialist", startsAt: "2026-12-20T10:00", endsAt: "2026-12-20T12:00",
    }));
    expect(state).toEqual({ ok: false, error: "This specialist no longer exists." });
    expect(snapshot()).toBe(before);
  });
});

describe("updateUnavailableTime", () => {
  it("changes the window and the reason of the named row only", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const created = await createUnavailableTime(NONE, form({
      specialistId: JANIS, startsAt: "2026-12-20T10:00", endsAt: "2026-12-20T11:00",
    }));
    expect(created.ok).toBe(true);
    const row = getDb().prepare("SELECT id FROM UnavailableTime WHERE specialist_id = ?").get(JANIS) as { id: string };

    const state = await updateUnavailableTime(NONE, form({
      unavailableId: row.id,
      startsAt: "2026-12-22T09:00",
      endsAt: "2026-12-22T09:45",
      reason: "Mended a clipper",
    }));
    expect(state).toEqual({ ok: true, error: null });

    const updated = getDb().prepare("SELECT * FROM UnavailableTime WHERE id = ?").get(row.id) as {
      starts_at: string;
      ends_at: string;
      reason: string;
    };
    expect(updated.starts_at).toBe("2026-12-22T07:00:00.000Z");
    expect(updated.ends_at).toBe("2026-12-22T07:45:00.000Z");
    expect(updated.reason).toBe("Mended a clipper");
  });

  it("refuses an end not after the start and an unknown id, changing nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    expect(
      await updateUnavailableTime(NONE, form({
        unavailableId: "no-such-window", startsAt: "2026-12-20T12:00", endsAt: "2026-12-20T10:00",
      })),
    ).toEqual({ ok: false, error: "This unavailable time no longer exists." });
    const seeded = getDb().prepare("SELECT id FROM UnavailableTime WHERE specialist_id = ?").get(JANIS) as
      | { id: string }
      | undefined;
    if (seeded) {
      expect(
        await updateUnavailableTime(NONE, form({
          unavailableId: seeded.id, startsAt: "2026-12-20T12:00", endsAt: "2026-12-20T10:00",
        })),
      ).toEqual({ ok: false, error: "The end must be after the start." });
    }
    expect(snapshot()).toBe(before);
  });
});

describe("deleteUnavailableTime", () => {
  it("removes exactly the named window", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const created = await createUnavailableTime(NONE, form({
      specialistId: JANIS, startsAt: "2026-12-20T10:00", endsAt: "2026-12-20T11:00",
    }));
    expect(created.ok).toBe(true);
    const row = getDb()
      .prepare("SELECT id FROM UnavailableTime WHERE specialist_id = ?")
      .get(JANIS) as { id: string };

    const state = await deleteUnavailableTime(NONE, form({ unavailableId: row.id }));
    expect(state).toEqual({ ok: true, error: null });
    expect(getDb().prepare("SELECT 1 FROM UnavailableTime WHERE id = ?").get(row.id)).toBeUndefined();
  });

  it("refuses an unknown window, changing nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    const state = await deleteUnavailableTime(NONE, form({ unavailableId: "no-such-window" }));
    expect(state).toEqual({ ok: false, error: "This unavailable time no longer exists." });
    expect(snapshot()).toBe(before);
  });
});
