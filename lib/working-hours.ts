"use server";

// The administrator's working-hours configuration (DEMO-7): the seven server
// actions that write the three delivered configuration tables, per specialist.
// The calendar reads the same rows through the delivered availability
// computation, so every successful write revalidates the shared screen list.
import { randomUUID } from "node:crypto";
import { getDb } from "./db";
import { getSessionUser } from "./session";
import { shopLocalToUtcIso } from "./shop-time";
import { revalidateCatalog } from "./catalog-revalidation";

export type WorkingHoursState = { ok: boolean; error: string | null };

const ERRORS = {
  notAdmin: "Only an administrator can manage working hours.",
  specialistGone: "This specialist no longer exists.",
  weekMissingTimes: "Every working day needs both a from and a to time.",
  weekInverted: "The from time must be before the to time.",
  holidayGone: "This holiday no longer exists.",
  holidayDate: "Enter a date for the holiday.",
  holidayName: "Enter a name for the holiday.",
  windowGone: "This unavailable time no longer exists.",
  windowStart: "Enter when the time starts.",
  windowEnd: "Enter when the time ends.",
  windowOrder: "The end must be after the start.",
} as const;

// The one place the three tables' writes run: BEGIN/COMMIT with a ROLLBACK on
// any throw, the same way lib/specialists.ts does it.
function withDbTransaction(work: () => void): void {
  const db = getDb();
  db.exec("BEGIN");
  try {
    work();
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function requireAdministrator(): Promise<true | { ok: false; error: string }> {
  return getSessionUser().then(
    (user) => (user?.role === "administrator" ? true : { ok: false, error: ERRORS.notAdmin }),
  );
}

function specialistExists(id: string): boolean {
  return getDb().prepare("SELECT id FROM Specialist WHERE id = ?").get(id) !== undefined;
}

// ---------- The week save (FR2, FR3) ----------

// The day_of_week the table uses: 0 = Sunday through 6 = Saturday, so the
// week save and the availability computation cannot disagree.
const DAY_COUNT = 7;

// A wall clock "HH:MM" -> minutes from midnight, or null when malformed.
function parseHhMm(value: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

type WeekDay = { dayOfWeek: number; works: boolean; from: string; to: string };

// The whole week exactly as the form sent it, all seven days in the table's
// weekday order, validated: a ticked day needs both times, from before to.
function parseWeek(formData: FormData): { days: WeekDay[]; error: string | null } {
  const days: WeekDay[] = [];
  for (let dow = 0; dow < DAY_COUNT; dow += 1) {
    const works = formData.get(`works-${dow}`) === "on";
    const from = String(formData.get(`from-${dow}`) ?? "").trim();
    const to = String(formData.get(`to-${dow}`) ?? "").trim();
    if (works) {
      const fromMinutes = parseHhMm(from);
      const toMinutes = parseHhMm(to);
      if (fromMinutes === null || toMinutes === null) return { days, error: ERRORS.weekMissingTimes };
      if (fromMinutes >= toMinutes) return { days, error: ERRORS.weekInverted };
    }
    days.push({ dayOfWeek: dow, works, from: works ? from : "", to: works ? to : "" });
  }
  return { days, error: null };
}

/**
 * Replace the specialist's whole week of working hours in one step: the
 * ticked days' from/to go in, the unticked days' stored hours come out.
 */
export async function saveWorkingWeek(_prev: WorkingHoursState, formData: FormData): Promise<WorkingHoursState> {
  const guard = await requireAdministrator();
  if (guard !== true) return guard;

  const specialistId = String(formData.get("specialistId") ?? "").trim();
  if (!specialistExists(specialistId)) return { ok: false, error: ERRORS.specialistGone };
  const { days, error } = parseWeek(formData);
  if (error) return { ok: false, error };

  withDbTransaction(() => {
    const db = getDb();
    db.prepare("DELETE FROM WorkingHours WHERE specialist_id = ?").run(specialistId);
    const insert = db.prepare(
      "INSERT INTO WorkingHours (id, specialist_id, day_of_week, start_time, end_time) VALUES (?, ?, ?, ?, ?)",
    );
    for (const day of days) {
      if (day.works) insert.run(randomUUID(), specialistId, day.dayOfWeek, day.from, day.to);
    }
  });
  revalidateCatalog();
  return { ok: true, error: null };
}

// ---------- Holidays (FR4, FR5) ----------

// A "YYYY-MM-DD" calendar date, well-formed and real (no 2026-02-30).
function parseDateKey(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
}

function holidayExists(id: string): boolean {
  return getDb().prepare("SELECT id FROM Holiday WHERE id = ?").get(id) !== undefined;
}

function holidayFields(formData: FormData): { date: string; name: string; error: string | null } {
  const date = String(formData.get("date") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  if (!parseDateKey(date)) return { date, name, error: ERRORS.holidayDate };
  if (!name) return { date, name, error: ERRORS.holidayName };
  return { date, name, error: null };
}

/** Create a holiday for the selected specialist. */
export async function createHoliday(_prev: WorkingHoursState, formData: FormData): Promise<WorkingHoursState> {
  const guard = await requireAdministrator();
  if (guard !== true) return guard;

  const specialistId = String(formData.get("specialistId") ?? "").trim();
  if (!specialistExists(specialistId)) return { ok: false, error: ERRORS.specialistGone };
  const { date, name, error } = holidayFields(formData);
  if (error) return { ok: false, error };

  getDb()
    .prepare("INSERT INTO Holiday (id, specialist_id, date, name) VALUES (?, ?, ?, ?)")
    .run(randomUUID(), specialistId, date, name);
  revalidateCatalog();
  return { ok: true, error: null };
}

/** Change the date and name of the named holiday. */
export async function updateHoliday(_prev: WorkingHoursState, formData: FormData): Promise<WorkingHoursState> {
  const guard = await requireAdministrator();
  if (guard !== true) return guard;

  const holidayId = String(formData.get("holidayId") ?? "").trim();
  if (!holidayExists(holidayId)) return { ok: false, error: ERRORS.holidayGone };
  const { date, name, error } = holidayFields(formData);
  if (error) return { ok: false, error };

  getDb().prepare("UPDATE Holiday SET date = ?, name = ? WHERE id = ?").run(date, name, holidayId);
  revalidateCatalog();
  return { ok: true, error: null };
}

/** Remove the named holiday. */
export async function deleteHoliday(_prev: WorkingHoursState, formData: FormData): Promise<WorkingHoursState> {
  const guard = await requireAdministrator();
  if (guard !== true) return guard;

  const holidayId = String(formData.get("holidayId") ?? "").trim();
  if (!holidayExists(holidayId)) return { ok: false, error: ERRORS.holidayGone };

  getDb().prepare("DELETE FROM Holiday WHERE id = ?").run(holidayId);
  revalidateCatalog();
  return { ok: true, error: null };
}

// ---------- Unavailable times (FR6, FR7) ----------

// The form's datetime-local values are shop-local wall clocks; the table
// stores the UTC instants, checked end after start.
function windowFields(formData: FormData): {
  startsAt: string | null;
  endsAt: string | null;
  reason: string;
  error: string | null;
} {
  const startRaw = String(formData.get("startsAt") ?? "").trim();
  const endRaw = String(formData.get("endsAt") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();
  const startsAt = startRaw ? shopLocalToUtcIso(startRaw) : null;
  const endsAt = endRaw ? shopLocalToUtcIso(endRaw) : null;
  if (!startRaw || startsAt === null) return { startsAt, endsAt, reason, error: ERRORS.windowStart };
  if (!endRaw || endsAt === null) return { startsAt, endsAt, reason, error: ERRORS.windowEnd };
  if (Date.parse(endsAt) <= Date.parse(startsAt)) return { startsAt, endsAt, reason, error: ERRORS.windowOrder };
  return { startsAt, endsAt, reason, error: null };
}

function windowExists(id: string): boolean {
  return getDb().prepare("SELECT id FROM UnavailableTime WHERE id = ?").get(id) !== undefined;
}

/** Create an unavailable time for the selected specialist. */
export async function createUnavailableTime(
  _prev: WorkingHoursState,
  formData: FormData,
): Promise<WorkingHoursState> {
  const guard = await requireAdministrator();
  if (guard !== true) return guard;

  const specialistId = String(formData.get("specialistId") ?? "").trim();
  if (!specialistExists(specialistId)) return { ok: false, error: ERRORS.specialistGone };
  const { startsAt, endsAt, reason, error } = windowFields(formData);
  if (error || startsAt === null || endsAt === null) return { ok: false, error: error ?? ERRORS.windowStart };

  getDb()
    .prepare("INSERT INTO UnavailableTime (id, specialist_id, starts_at, ends_at, reason) VALUES (?, ?, ?, ?, ?)")
    .run(randomUUID(), specialistId, startsAt, endsAt, reason);
  revalidateCatalog();
  return { ok: true, error: null };
}

/** Change the window and the reason of the named unavailable time. */
export async function updateUnavailableTime(
  _prev: WorkingHoursState,
  formData: FormData,
): Promise<WorkingHoursState> {
  const guard = await requireAdministrator();
  if (guard !== true) return guard;

  const unavailableId = String(formData.get("unavailableId") ?? "").trim();
  if (!windowExists(unavailableId)) return { ok: false, error: ERRORS.windowGone };
  const { startsAt, endsAt, reason, error } = windowFields(formData);
  if (error || startsAt === null || endsAt === null) return { ok: false, error: error ?? ERRORS.windowStart };

  getDb()
    .prepare("UPDATE UnavailableTime SET starts_at = ?, ends_at = ?, reason = ? WHERE id = ?")
    .run(startsAt, endsAt, reason, unavailableId);
  revalidateCatalog();
  return { ok: true, error: null };
}

/** Remove the named unavailable time. */
export async function deleteUnavailableTime(
  _prev: WorkingHoursState,
  formData: FormData,
): Promise<WorkingHoursState> {
  const guard = await requireAdministrator();
  if (guard !== true) return guard;

  const unavailableId = String(formData.get("unavailableId") ?? "").trim();
  if (!windowExists(unavailableId)) return { ok: false, error: ERRORS.windowGone };

  getDb().prepare("DELETE FROM UnavailableTime WHERE id = ?").run(unavailableId);
  revalidateCatalog();
  return { ok: true, error: null };
}
