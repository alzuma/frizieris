// @vitest-environment node
// T3, T4-T7 and T10 (DEMO-8): the administrator's booking create, proven
// against a temporary database with a real session cookie and a stubbed
// revalidatePath, the same way the working-hours actions are tested. The
// seeded administrator (migration 003) and catalog (migration 004) are the
// data under test; the availability engine is the real one, so the slot
// refusals come from the delivered computation, not a stub - except the
// last test, which bypasses the engine gate on purpose to prove the
// database trigger stays the last line of defence.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { getDb, closeDb } from "../lib/db";
import * as availability from "../lib/availability";
import { createAdminBooking, type AdminBookingState } from "../lib/admin-bookings";
import { SESSION_COOKIE } from "../lib/session";
import { shopLocalToUtcIso } from "../lib/shop-time";
import { verifyPassword } from "../lib/password";
import { ACCOUNT_ERRORS } from "../lib/account";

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
const NONE: AdminBookingState = {
  ok: false,
  error: null,
  bookingId: null,
  customerName: null,
  password: null,
  bookingDate: null,
};
const LOCKED_OUT: AdminBookingState = { ...NONE, error: "Only an administrator can manage bookings." };

// Seeded ids (migrations 003 and 004).
const ADMIN = "c1f8a2b0-6f4d-4e3a-9b2c-7d5e8f0a1b3c"; // the seeded administrator
const JANIS_USER = "7c8d9e0f-0011-4b5c-9a6d-1b2c3d4e5f11"; // Jānis's customer account
const JANIS = "5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11"; // offers the haircut
const HAIRCUT = "9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01"; // 45 minutes
const COLOUR = "9a1b2c3d-0004-4a6b-8c7d-0a1b2c3d4e04"; // not offered by Jānis

let dir: string;

// The first Monday-Friday shop date at least `offset` days out: inside the
// engine's month window, and every seeded specialist works those days
// 09:00-18:00.
const WORKDAY_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Riga",
  weekday: "short",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
function workday(offset: number): string {
  let instant = Date.now() + offset * 86_400_000;
  for (;;) {
    const parts = WORKDAY_FMT.formatToParts(new Date(instant));
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    if (get("weekday") !== "Sat" && get("weekday") !== "Sun") {
      return `${get("year")}-${get("month")}-${get("day")}`;
    }
    instant += 86_400_000;
  }
}

function bookingForm(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

// The form exactly as the modal sends it, with overrides.
function createForm(mode: "existing" | "new", over: Record<string, string> = {}): FormData {
  return bookingForm({
    mode: "existing",
    customerId: "cust1",
    serviceId: HAIRCUT,
    specialistId: JANIS,
    date: workday(1),
    time: "10:00",
    ...(mode === "new"
      ? { mode: "new", newName: "Rita Rumba", newEmail: "rita@test.local", newPhone: "26001234" }
      : {}),
    ...over,
  });
}

// Every row of the tables these actions write, in one comparable string.
function snapshot(): string {
  const db = getDb();
  return JSON.stringify({
    users: db.prepare("SELECT * FROM User ORDER BY id").all(),
    bookings: db.prepare("SELECT * FROM Booking ORDER BY id").all(),
  });
}

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-admin-bookings-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "fresh.db");
  jar.clear();
  vi.clearAllMocks();
  // An unlinked customer account: the "existing customer" test data.
  getDb()
    .prepare(
      "INSERT INTO User (id, email, password_hash, full_name, phone, role) VALUES ('cust1', 'cust1@test.local', 'h', 'One', '20000000', 'customer')",
    )
    .run();
});

afterEach(() => {
  closeDb();
  vi.restoreAllMocks();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("createAdminBooking", () => {
  it("T3: a signed-out caller and a customer get the refusal and an unchanged database, issued directly", async () => {
    const before = snapshot();

    const anonymous = await createAdminBooking(NONE, createForm("existing"));
    expect(anonymous).toEqual(LOCKED_OUT);

    jar.set(SESSION_COOKIE, JANIS_USER); // a customer-role session
    const customer = await createAdminBooking(NONE, createForm("existing"));
    expect(customer).toEqual(LOCKED_OUT);

    expect(snapshot()).toBe(before);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("T4: an administrator saves a confirmed booking for an existing customer, with the given fields and the notes", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const date = workday(1);
    const state = await createAdminBooking(NONE, createForm("existing", { date, notes: "Bring a hat" }));
    expect(state).toEqual({
      ok: true,
      error: null,
      bookingId: expect.any(String),
      customerName: "One",
      password: null,
      bookingDate: date,
    });

    const booking = getDb().prepare("SELECT * FROM Booking WHERE id = ?").get(state.bookingId) as Record<string, string>;
    expect(booking.customer_id).toBe("cust1");
    expect(booking.service_id).toBe(HAIRCUT);
    expect(booking.specialist_id).toBe(JANIS);
    expect(booking.status).toBe("confirmed");
    expect(booking.notes).toBe("Bring a hat");
    expect(booking.cancelled_at).toBeNull();
    const startUtc = shopLocalToUtcIso(`${date}T10:00`) as string;
    expect(booking.starts_at).toBe(startUtc);
    expect(booking.ends_at).toBe(new Date(Date.parse(startUtc) + 45 * 60_000).toISOString());
    // No account was created for the existing customer.
    const users = getDb().prepare("SELECT COUNT(*) AS n FROM User WHERE email LIKE 'rita%'").get() as { n: number };
    expect(users.n).toBe(0);
    expect(revalidatePath).toHaveBeenCalledWith("/admin/bookings");
    expect(revalidatePath).toHaveBeenCalledWith("/bookings");
  });

  it("T6 (quick create): stores the customer and the booking together, carries the password once, and the account verifies against it", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const date = workday(1);
    const state = await createAdminBooking(NONE, createForm("new", { date }));
    expect(state.ok).toBe(true);
    expect(state.customerName).toBe("Rita Rumba");
    expect(state.password).toHaveLength(10);
    expect(state.bookingId).toBeTruthy();
    expect(state.bookingDate).toBe(date);

    const db = getDb();
    const user = db.prepare("SELECT * FROM User WHERE email = 'rita@test.local'").get() as Record<string, string>;
    expect(user.role).toBe("customer");
    expect(user.phone).toBe("26001234");
    expect(verifyPassword(state.password as string, user.password_hash)).toBe(true);

    const booking = db.prepare("SELECT * FROM Booking WHERE id = ?").get(state.bookingId) as Record<string, string>;
    expect(booking.customer_id).toBe(user.id);
    expect(booking.status).toBe("confirmed");
  });

  it("T6 (quick create): stores the phone as a dash when it is left empty", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await createAdminBooking(NONE, createForm("new", { newPhone: "" }));
    expect(state.ok).toBe(true);
    const user = getDb().prepare("SELECT phone FROM User WHERE email = 'rita@test.local'").get() as { phone: string };
    expect(user.phone).toBe("-");
  });

  it("T5: refuses each invalid shape with the spec's string and changes nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    const date = workday(1);

    const cases: { fields: Record<string, string>; error: string }[] = [
      { fields: { serviceId: "", specialistId: JANIS }, error: "Pick a service for the booking." },
      { fields: { serviceId: "no-such-service" }, error: "This service is no longer available." },
      { fields: { serviceId: HAIRCUT, specialistId: "" }, error: "Pick a specialist for the booking." },
      { fields: { serviceId: HAIRCUT, specialistId: "no-such-specialist" }, error: "This specialist is no longer available." },
      { fields: { serviceId: COLOUR, specialistId: JANIS }, error: "This specialist does not offer that service." },
      { fields: { date: "2020-01-06" }, error: "Pick a valid start time for the booking." },
      { fields: { date: "2026-13-40" }, error: "Pick a valid start time for the booking." },
      { fields: { time: "10:5" }, error: "Pick a valid start time for the booking." },
      { fields: { time: "25:00" }, error: "Pick a valid start time for the booking." },
      // The engine's own refusals, asked through the action.
      { fields: { time: "10:15" }, error: "This time has just been taken. Please pick another." }, // off the 30-minute grid
      { fields: { time: "08:00" }, error: "This time has just been taken. Please pick another." }, // before the working window
    ];
    for (const { fields, error } of cases) {
      const state = await createAdminBooking(NONE, createForm("existing", { date, ...fields }));
      expect(state, JSON.stringify(fields)).toEqual({ ...NONE, error });
    }

    // An existing customer that no longer exists.
    const gone = await createAdminBooking(NONE, createForm("existing", { customerId: "no-such-customer" }));
    expect(gone).toEqual({ ...NONE, error: "This customer no longer exists." });

    // The quick create goes through the delivered account rules.
    const badEmail = await createAdminBooking(NONE, createForm("new", { newEmail: "not-an-email" }));
    expect(badEmail).toEqual({ ...NONE, error: ACCOUNT_ERRORS.noEmail });
    const noName = await createAdminBooking(NONE, createForm("new", { newName: "   " }));
    expect(noName).toEqual({ ...NONE, error: ACCOUNT_ERRORS.noName });

    expect(snapshot()).toBe(before);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("T5 (taken slot): a conflicting time is refused at write time and nothing is stored", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const date = workday(1);
    const first = await createAdminBooking(NONE, createForm("existing", { date }));
    expect(first.ok).toBe(true);

    // 10:30 sits inside the first booking's 10:00-10:45.
    const second = await createAdminBooking(NONE, createForm("existing", { date, time: "10:30" }));
    expect(second).toEqual({ ...NONE, error: "This time has just been taken. Please pick another." });

    const count = getDb().prepare("SELECT COUNT(*) AS n FROM Booking").get() as { n: number };
    expect(count.n).toBe(1);
  });

  it("T7: a quick create on a taken email stores neither the account nor the booking", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    const state = await createAdminBooking(NONE, createForm("new", { newEmail: "kristaps@example.com" }));
    expect(state).toEqual({ ...NONE, error: ACCOUNT_ERRORS.emailTaken });
    expect(snapshot()).toBe(before);
  });

  it("T10: with the engine gate bypassed, the database trigger aborts the overlapping write and nothing lands", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const db = getDb();
    const date = workday(1);
    db.prepare(
      "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('cx', 'cx@test.local', 'h', 'Cx', 'customer')",
    ).run();
    const startUtc = shopLocalToUtcIso(`${date}T10:00`) as string;
    db.prepare(
      "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('bx', 'cx', ?, ?, ?, ?, 'confirmed')",
    ).run(HAIRCUT, JANIS, startUtc, new Date(Date.parse(startUtc) + 45 * 60_000).toISOString());
    const before = snapshot();

    // The race the trigger guards: the engine is made to believe the slot
    // is free, as it would be if the other booking landed between the
    // check and the write.
    const real = availability.getAvailability;
    vi.spyOn(availability, "getAvailability").mockImplementation((opts) => {
      const result = real(opts);
      const days: typeof result.days = {};
      for (const [key, slots] of Object.entries(result.days)) {
        days[key] =
          key === date && !slots.some((s) => s.time === "10:00")
            ? [...slots, { time: "10:00", startUtc }]
            : slots;
      }
      return { ...result, days };
    });

    const state = await createAdminBooking(NONE, createForm("existing", { date, customerId: "cx", time: "10:00" }));
    expect(state).toEqual({ ...NONE, error: "This time has just been taken. Please pick another." });
    expect(snapshot()).toBe(before);
  });
});
