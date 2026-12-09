// @vitest-environment node
// T3 (update and cancel), T8, T9 and T11 (DEMO-8): the administrator's
// booking edit, cancel and customer search, proven against a temporary
// database with a real session cookie and a stubbed revalidatePath, the
// same way the working-hours actions are tested. The availability engine
// is the real one, so the slot refusals come from the delivered
// computation; the cancel test asks the engine directly that the freed
// time is offered again.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { getDb, closeDb } from "../lib/db";
import {
  createAdminBooking,
  updateAdminBooking,
  cancelAdminBooking,
  searchCustomers,
  type AdminBookingState,
  type CancelBookingState,
} from "../lib/admin-bookings";
import { loadAvailability } from "../lib/bookings";
import { SESSION_COOKIE } from "../lib/session";
import { shopLocalToUtcIso } from "../lib/shop-time";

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
const CANCEL_NONE: CancelBookingState = { ok: false, error: null };
const LOCKED_OUT: AdminBookingState = { ...NONE, error: "Only an administrator can manage bookings." };

// Seeded ids (migrations 003 and 004).
const ADMIN = "c1f8a2b0-6f4d-4e3a-9b2c-7d5e8f0a1b3c"; // the seeded administrator
const JANIS_USER = "7c8d9e0f-0011-4b5c-9a6d-1b2c3d4e5f11"; // Jānis's customer account
const JANIS = "5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11"; // offers the haircut
const HAIRCUT = "9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01"; // 45 minutes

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

function createForm(over: Record<string, string> = {}): FormData {
  return bookingForm({
    mode: "new",
    newName: "Rita Rumba",
    newEmail: "rita@test.local",
    newPhone: "26001234",
    serviceId: HAIRCUT,
    specialistId: JANIS,
    date: workday(1),
    time: "10:00",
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
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-admin-bookings-edit-"));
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
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

async function seedBooking(): Promise<AdminBookingState> {
  const state = await createAdminBooking(NONE, createForm());
  expect(state.ok).toBe(true);
  return state;
}

function editForm(bookingId: string, over: Record<string, string> = {}): FormData {
  return bookingForm({
    bookingId,
    mode: "existing",
    customerId: "cust1",
    serviceId: HAIRCUT,
    specialistId: JANIS,
    date: workday(1),
    time: "10:00",
    ...over,
  });
}

describe("T3 the guards on update and cancel", () => {
  it("a signed-out caller and a customer get the refusal and an unchanged database, issued directly", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const seeded = await seedBooking();
    jar.clear();
    vi.clearAllMocks(); // the seed's own revalidation is not this test's

    const before = snapshot();
    const update = editForm(seeded.bookingId as string, { date: workday(2) });

    expect(await updateAdminBooking(NONE, update)).toEqual(LOCKED_OUT);
    expect(await cancelAdminBooking(CANCEL_NONE, bookingForm({ bookingId: seeded.bookingId as string }))).toEqual({
      ok: false,
      error: "Only an administrator can manage bookings.",
    });

    jar.set(SESSION_COOKIE, JANIS_USER); // a customer-role session
    expect(await updateAdminBooking(NONE, update)).toEqual(LOCKED_OUT);
    expect(await cancelAdminBooking(CANCEL_NONE, bookingForm({ bookingId: seeded.bookingId as string }))).toEqual({
      ok: false,
      error: "Only an administrator can manage bookings.",
    });

    expect(snapshot()).toBe(before);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("updateAdminBooking", () => {
  it("T8: moves the booking to a new time and existing customer, on the same row, still confirmed", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const seeded = await seedBooking();
    const date = workday(2);

    const state = await updateAdminBooking(NONE, editForm(seeded.bookingId as string, { date, time: "11:00", notes: "Moved" }));
    expect(state.ok).toBe(true);
    expect(state.customerName).toBe("One");
    expect(state.password).toBeNull();
    expect(state.bookingDate).toBe(date);
    expect(state.bookingId).toBe(seeded.bookingId);

    const db = getDb();
    // The same row: nothing was created, nothing deleted.
    const { n } = db.prepare("SELECT COUNT(*) AS n FROM Booking").get() as { n: number };
    expect(n).toBe(1);
    const booking = db.prepare("SELECT * FROM Booking WHERE id = ?").get(seeded.bookingId) as Record<string, string>;
    expect(booking.customer_id).toBe("cust1");
    expect(booking.status).toBe("confirmed");
    expect(booking.notes).toBe("Moved");
    expect(booking.cancelled_at).toBeNull();
    const startUtc = shopLocalToUtcIso(`${date}T11:00`) as string;
    expect(booking.starts_at).toBe(startUtc);
    expect(revalidatePath).toHaveBeenCalledWith("/admin/bookings");
  });

  it("T8: refuses a booking that is gone, in the past or already cancelled, with the spec's strings", async () => {
    jar.set(SESSION_COOKIE, ADMIN);

    const unknown = await updateAdminBooking(NONE, editForm("no-such-booking"));
    expect(unknown).toEqual({ ...NONE, error: "This booking no longer exists." });

    const seeded = await seedBooking();
    const past = await updateAdminBooking(NONE, editForm(seeded.bookingId as string, { date: "2020-01-06" }));
    expect(past).toEqual({ ...NONE, error: "Pick a valid start time for the booking." });

    const cancelled = await cancelAdminBooking(CANCEL_NONE, bookingForm({ bookingId: seeded.bookingId as string }));
    expect(cancelled).toEqual({ ok: true, error: null });

    const afterCancel = await updateAdminBooking(NONE, editForm(seeded.bookingId as string, { date: workday(2) }));
    expect(afterCancel).toEqual({ ...NONE, error: "This booking no longer exists." });

    // The cancel stored its mark, and the refused updates changed nothing.
    const booking = getDb()
      .prepare("SELECT status, cancelled_at FROM Booking WHERE id = ?")
      .get(seeded.bookingId) as { status: string; cancelled_at: string | null };
    expect(booking.status).toBe("cancelled");
    expect(booking.cancelled_at).toBeTruthy();
  });

  it("T8: a move onto another confirmed booking's slot is refused and the row keeps its old time", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const date = workday(1);
    const first = await createAdminBooking(NONE, createForm({ date }));
    expect(first.ok).toBe(true);
    const second = await createAdminBooking(
      NONE,
      createForm({ date, newEmail: "other@test.local", newPhone: "", time: "12:00" }),
    );
    expect(second.ok).toBe(true);

    const ontoOther = await updateAdminBooking(NONE, editForm(first.bookingId as string, { date, time: "12:00" }));
    expect(ontoOther).toEqual({ ...NONE, error: "This time has just been taken. Please pick another." });

    const booking = getDb().prepare("SELECT starts_at FROM Booking WHERE id = ?").get(first.bookingId) as {
      starts_at: string;
    };
    expect(booking.starts_at).toBe(shopLocalToUtcIso(`${date}T10:00`));
  });

  it("T9 (edit keeps its own time): saving the booking at its current time is allowed only because the engine excludes the booking's own overlap", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const seeded = await seedBooking();
    const date = workday(1);

    const same = await updateAdminBooking(NONE, editForm(seeded.bookingId as string, { date, time: "10:00" }));
    expect(same.ok).toBe(true);
    expect(same.error).toBeNull();
    expect(same.bookingId).toBe(seeded.bookingId);
    expect(same.customerName).toBe("One");
    expect(same.bookingDate).toBe(date);
  });
});

describe("cancelAdminBooking", () => {
  it("T9: cancels a confirmed booking once, with the cancellation mark, and the freed time is offered by the engine again", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const date = workday(1);
    const seeded = await createAdminBooking(NONE, createForm({ date }));
    expect(seeded.ok).toBe(true);

    // The slot is taken while the booking stands.
    const taken = (await loadAvailability(HAIRCUT, JANIS)).days[date] ?? [];
    expect(taken.some((slot) => slot.time === "10:00")).toBe(false);

    const first = await cancelAdminBooking(CANCEL_NONE, bookingForm({ bookingId: seeded.bookingId as string }));
    expect(first).toEqual({ ok: true, error: null });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/bookings");

    const booking = getDb()
      .prepare("SELECT status, cancelled_at FROM Booking WHERE id = ?")
      .get(seeded.bookingId) as { status: string; cancelled_at: string | null };
    expect(booking.status).toBe("cancelled");
    expect(booking.cancelled_at).toBeTruthy();

    // The freed time is offered again, the customer flow's own rule.
    const freed = (await loadAvailability(HAIRCUT, JANIS)).days[date] ?? [];
    expect(freed.some((slot) => slot.time === "10:00")).toBe(true);
  });

  it("refuses the second cancel with the spec's string", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const seeded = await seedBooking();

    const first = await cancelAdminBooking(CANCEL_NONE, bookingForm({ bookingId: seeded.bookingId as string }));
    expect(first).toEqual({ ok: true, error: null });

    const second = await cancelAdminBooking(CANCEL_NONE, bookingForm({ bookingId: seeded.bookingId as string }));
    expect(second).toEqual({ ok: false, error: "This booking no longer exists." });
  });
});

describe("searchCustomers", () => {
  it("T11: matches a customer account by name or email, never a specialist's or the administrator's account", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    getDb()
      .prepare(
        "INSERT INTO User (id, email, password_hash, full_name, phone, role) VALUES ('cust2', 'raimonds@test.local', 'h', 'Raimonds Berzins', '26001111', 'customer')",
      )
      .run();

    // The empty term lists every customer account: cust1 and cust2, and no
    // one of the specialist's accounts or the administrator.
    const all = await searchCustomers("");
    expect(all.map((m) => m.fullName).sort()).toEqual(["One", "Raimonds Berzins"]);
    expect(all.find((m) => m.fullName === "Raimonds Berzins")?.phone).toBe("26001111");

    // A name match, case-insensitive.
    const byName = await searchCustomers("rai");
    expect(byName.map((m) => m.fullName)).toEqual(["Raimonds Berzins"]);

    // An email match.
    const byEmail = await searchCustomers("cust1@");
    expect(byEmail.map((m) => m.fullName)).toEqual(["One"]);

    // A term with no match.
    expect(await searchCustomers("nobody")).toEqual([]);
  });

  it("T3: a locked-out caller gets no directory", async () => {
    expect(await searchCustomers("")).toEqual([]);
    jar.set(SESSION_COOKIE, JANIS_USER);
    expect(await searchCustomers("")).toEqual([]);
  });
});
