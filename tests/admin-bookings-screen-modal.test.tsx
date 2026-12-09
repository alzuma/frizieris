// @vitest-environment jsdom
// T14, T15 and T16 (DEMO-8): the Bookings screen's new-booking and
// edit-booking modal - the date prefill from the day and the month view,
// the customer search with its no-match hint, the engine's offered times
// and their refresh on a changed selection, the edit modal's prefill with
// the booking's own time still offered, the two-step in-card cancel, the
// modal's dismissals without saving, the blank quick-create name's
// refusal and refocus, and the quick create's one-time password.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const h = vi.hoisted(() => ({
  cookieJar: new Map<string, string>(),
  push: vi.fn(),
}));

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
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  usePathname: () => "/",
  useRouter: () => ({ push: h.push, replace: vi.fn(), back: vi.fn() }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { getDb, closeDb } from "../lib/db";
import { signIn } from "../lib/auth";
import { shopLocalToUtcIso, utcIsoToShopLocalInput } from "../lib/shop-time";
import { verifyPassword } from "../lib/password";
import { ACCOUNT_ERRORS } from "../lib/account";

// Seeded ids (migrations 003 and 004).
const JANIS = "5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11";
const MARIS = "5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22";
const HAIRCUT = "9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01";
const COLOUR = "9a1b2c3d-0004-4a6b-8c7d-0a1b2c3d4e04";

let dir: string;

const DAY_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Riga",
  weekday: "short",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
function shopDay(offsetDays: number): { key: string; weekday: string } {
  const instant = Date.now() + offsetDays * 86_400_000;
  const parts = DAY_FMT.formatToParts(new Date(instant));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { key: `${get("year")}-${get("month")}-${get("day")}`, weekday: get("weekday") };
}
function futureWorkday(): string {
  let offset = 1;
  let day = shopDay(offset);
  while (day.weekday === "Sat" || day.weekday === "Sun") {
    offset += 1;
    day = shopDay(offset);
  }
  return day.key;
}
function nextSaturday(): string {
  let offset = 1;
  let day = shopDay(offset);
  while (day.weekday !== "Sat") {
    offset += 1;
    day = shopDay(offset);
  }
  return day.key;
}

function formData(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

function renderBookings(searchParams: Record<string, string> = {}) {
  return import("../app/admin/bookings/page")
    .then((m) => m.default({ params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) }))
    .then((element) => render(element));
}

async function signedInAdmin(): Promise<void> {
  await expect(
    signIn({ error: null }, formData({ email: "kristaps@example.com", password: "kristaps" })),
  ).rejects.toThrow();
}

function bookingCount(): number {
  return (getDb().prepare("SELECT COUNT(*) AS n FROM Booking").get() as { n: number }).n;
}

function seedBooking(
  id: string,
  customerId: string,
  serviceId: string,
  specialistId: string,
  date: string,
  time: string,
  minutes: number,
  notes: string | null = null,
): void {
  const startUtc = shopLocalToUtcIso(`${date}T${time}`) as string;
  getDb()
    .prepare(
      "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(id, customerId, serviceId, specialistId, startUtc, new Date(Date.parse(startUtc) + minutes * 60_000).toISOString(), "confirmed", notes);
}

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-bookings-modal-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "fresh.db");
  h.cookieJar.clear();
  h.push.mockClear();
  const db = getDb();
  db.prepare(
    "INSERT INTO User (id, email, password_hash, full_name, phone, role) VALUES ('ca', 'anna-c@example.com', 'x', 'Anna Ozola', '26001001', 'customer')",
  ).run();
  db.prepare(
    "INSERT INTO User (id, email, password_hash, full_name, phone, role) VALUES ('cb', 'baldurs-c@example.com', 'x', 'Baldurs Krievs', '26001002', 'customer')",
  ).run();
});

afterEach(() => {
  closeDb();
  cleanup();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

async function openCreateModal(): Promise<void> {
  // On a day without bookings the empty state offers the entry point too;
  // the header's is the first one.
  fireEvent.click(screen.getAllByRole("button", { name: "+ New booking" })[0]);
  await screen.findByRole("dialog", { name: "New booking" });
}

async function fillQuickCustomer(name: string, email: string): Promise<void> {
  fireEvent.focus(document.getElementById("bk-customer")!);
  fireEvent.click(await screen.findByRole("button", { name: "+ New customer" }));
  fireEvent.change(document.getElementById("bk-new-name")!, { target: { value: name } });
  fireEvent.change(document.getElementById("bk-new-email")!, { target: { value: email } });
}

// Choose the service and specialist the test names, and wait until the
// engine has offered the times for them.
async function pick(serviceId: string, specialistId: string): Promise<HTMLSelectElement> {
  fireEvent.change(document.getElementById("bk-service")!, { target: { value: serviceId } });
  fireEvent.change(document.getElementById("bk-specialist")!, { target: { value: specialistId } });
  const time = document.getElementById("bk-time") as HTMLSelectElement;
  await waitFor(() => expect(time.options.length).toBeGreaterThan(1));
  return time;
}

describe("T14 the create modal", () => {
  it("prefills the viewed day, searches the directory with the no-match hint, offers the engine's times and refreshes them on a changed date", async () => {
    await signedInAdmin();
    const date = futureWorkday();
    await renderBookings({ date });
    await openCreateModal();

    // The date the day view is showing.
    expect((document.getElementById("bk-date") as HTMLInputElement).value).toBe(date);

    // The directory search: focusing lists the customer accounts.
    const combo = document.getElementById("bk-customer") as HTMLInputElement;
    fireEvent.focus(combo);
    await screen.findByRole("button", { name: "+ New customer" });
    expect(await screen.findByRole("button", { name: /Anna Ozola/ })).toBeTruthy();

    // A term with no match offers the hint and the new-customer option.
    fireEvent.change(combo, { target: { value: "zzz" } });
    expect(await screen.findByText("No matches. Create a new customer.")).toBeTruthy();

    // Choosing a customer fills the box with the full name.
    fireEvent.change(combo, { target: { value: "anna" } });
    fireEvent.click(await screen.findByRole("button", { name: /Anna Ozola/ }));
    expect((document.getElementById("bk-customer") as HTMLInputElement).value).toBe("Anna Ozola");

    // The specialists filter to those offering the chosen service.
    fireEvent.change(document.getElementById("bk-service")!, { target: { value: COLOUR } });
    expect([...(document.getElementById("bk-specialist") as HTMLSelectElement).options].map((o) => o.textContent)).toEqual([
      "Pick a specialist",
      "Māris Kalniņš",
    ]);
    const time = await pick(COLOUR, MARIS);
    expect([...time.options].some((o) => o.value === "10:00")).toBe(true);
    expect([...time.options].some((o) => o.value === "10:15")).toBe(false);

    // A weekend: the specialist does not work, the chosen time is dropped.
    fireEvent.change(document.getElementById("bk-date")!, { target: { value: nextSaturday() } });
    await waitFor(() => expect(time.value).toBe(""));
    expect(time.options.length).toBe(1);
  });

  it("prefills today from the month view", async () => {
    await signedInAdmin();
    const today = utcIsoToShopLocalInput(new Date().toISOString()).slice(0, 10);
    await renderBookings({});
    await openCreateModal();
    expect((document.getElementById("bk-date") as HTMLInputElement).value).toBe(today);
  });

  it("navigates to the booking's day view on a saved existing-customer booking", async () => {
    await signedInAdmin();
    const date = futureWorkday();
    const { container } = await renderBookings({ date });
    await openCreateModal();

    const combo = document.getElementById("bk-customer") as HTMLInputElement;
    fireEvent.focus(combo);
    fireEvent.click(await screen.findByRole("button", { name: /Anna Ozola/ }));
    const time = await pick(HAIRCUT, JANIS);
    fireEvent.change(time, { target: { value: "10:00" } });
    fireEvent.submit(container.querySelector("form")!);

    await waitFor(() => expect(h.push).toHaveBeenCalledWith(`/admin/bookings?date=${date}`));
    const booking = getDb()
      .prepare("SELECT status FROM Booking WHERE customer_id = 'ca'")
      .get() as { status: string };
    expect(booking.status).toBe("confirmed");
  });
});

describe("T15 the edit modal", () => {
  it("prefills every field and keeps the booking's own time offered through the engine's exclusion", async () => {
    await signedInAdmin();
    const date = futureWorkday();
    seedBooking("e1", "ca", HAIRCUT, JANIS, date, "10:00", 45, "Bring a hat");
    seedBooking("e2", "cb", HAIRCUT, JANIS, date, "12:00", 45);
    await renderBookings({ date });

    // The first card is e1, the 10:00 booking.
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    await screen.findByRole("dialog", { name: "Edit booking · Anna Ozola" });

    expect((document.getElementById("bk-customer") as HTMLInputElement).value).toBe("Anna Ozola");
    expect((document.getElementById("bk-service") as HTMLSelectElement).value).toBe(HAIRCUT);
    expect((document.getElementById("bk-specialist") as HTMLSelectElement).value).toBe(JANIS);
    expect((document.getElementById("bk-date") as HTMLInputElement).value).toBe(date);
    expect((document.getElementById("bk-notes") as HTMLTextAreaElement).value).toBe("Bring a hat");

    const time = document.getElementById("bk-time") as HTMLSelectElement;
    await waitFor(() => expect(time.value).toBe("10:00"));
    // The booking's own 10:00 stands among the offered times - without the
    // P1 exclusion it would be blocked by its own overlap - and the other
    // booking's 12:00 does not.
    expect([...time.options].some((o) => o.value === "10:00")).toBe(true);
    expect([...time.options].some((o) => o.value === "09:30")).toBe(true);
    expect([...time.options].some((o) => o.value === "12:00")).toBe(false);
    expect([...time.options].some((o) => o.value === "12:30")).toBe(false);

    // A changed date is a new availability question: the booking's own
    // time is no longer on it, and the selection drops to none.
    fireEvent.change(document.getElementById("bk-date")!, { target: { value: nextSaturday() } });
    await waitFor(() => expect(time.value).toBe(""));
    expect(time.options.length).toBe(1);
  });
});

describe("T16 the card's cancel and the modal's dismissals", () => {
  it("runs the two-step in-card cancel, keeps a refused error on its own card, and the re-rendered day view drops the card", async () => {
    await signedInAdmin();
    const date = futureWorkday();
    seedBooking("c1", "ca", HAIRCUT, JANIS, date, "10:00", 45);
    seedBooking("c2", "cb", COLOUR, MARIS, date, "14:00", 90);
    await renderBookings({ date });
    const c1Card = screen.getByText("10:00–10:45").closest(".bk-card") as HTMLElement;
    const c2Card = screen.getByText("14:00–15:30").closest(".bk-card") as HTMLElement;

    fireEvent.click(within(c1Card).getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("Cancel this booking?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Yes, cancel" })).toBeTruthy();

    // Keeping the booking closes the question and changes nothing.
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(screen.queryByText("Cancel this booking?")).toBeNull();
    expect((getDb().prepare("SELECT status FROM Booking WHERE id = 'c1'").get() as { status: string }).status).toBe(
      "confirmed",
    );

    // Confirming cancels, stores the mark, and closes the question.
    fireEvent.click(within(c1Card).getByRole("button", { name: "Cancel" }));
    const confirmForm = (await screen.findByText("Cancel this booking?")).closest("form")!;
    fireEvent.submit(confirmForm);
    await waitFor(() => {
      const row = getDb().prepare("SELECT status, cancelled_at FROM Booking WHERE id = 'c1'").get() as {
        status: string;
        cancelled_at: string | null;
      };
      expect(row.status).toBe("cancelled");
      expect(row.cancelled_at).toBeTruthy();
    });
    await waitFor(() => expect(screen.queryByText("Cancel this booking?")).toBeNull());

    // The stale c1 card is still on screen; cancelling it again is refused,
    // and the refusal stands under c1's own confirmation only.
    fireEvent.click(within(c1Card).getByRole("button", { name: "Cancel" }));
    const refusedForm = (await screen.findByText("Cancel this booking?")).closest("form")!;
    fireEvent.submit(refusedForm);
    expect(await screen.findByText("This booking no longer exists.")).toBeTruthy();

    // Keeping drops the refusal, and the other card's confirmation opens
    // clean.
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    fireEvent.click(within(c2Card).getByRole("button", { name: "Cancel" }));
    expect(await screen.findByText("Cancel this booking?")).toBeTruthy();
    expect(screen.queryByText("This booking no longer exists.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));

    const { container } = await renderBookings({ date });
    expect(container.querySelectorAll(".bk-card").length).toBe(1);
    expect(container.textContent).toContain("14:00–15:30");
  });

  it("closes on Cancel, Escape and the dim area without saving", async () => {
    await signedInAdmin();
    const date = futureWorkday();
    await renderBookings({ date });
    expect(bookingCount()).toBe(0);

    // The Cancel button.
    await openCreateModal();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    // Escape.
    await openCreateModal();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    // The dim area.
    await openCreateModal();
    fireEvent.click(document.querySelector(".svc-modal-overlay")!);
    expect(screen.queryByRole("dialog")).toBeNull();

    expect(bookingCount()).toBe(0);
  });

  it("blocks a blank quick-create name, shows the refusal, and refocuses the name field", async () => {
    await signedInAdmin();
    const date = futureWorkday();
    const { container } = await renderBookings({ date });
    await openCreateModal();

    fireEvent.focus(document.getElementById("bk-customer")!);
    fireEvent.click(await screen.findByRole("button", { name: "+ New customer" }));
    fireEvent.change(document.getElementById("bk-new-phone")!, { target: { value: "26112233" } });
    fireEvent.change(document.getElementById("bk-new-email")!, { target: { value: "newc@example.com" } });
    const time = await pick(HAIRCUT, JANIS);
    fireEvent.change(time, { target: { value: "10:00" } });

    fireEvent.submit(container.querySelector("form")!);

    expect(await screen.findByText(ACCOUNT_ERRORS.noName)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById("bk-new-name")));
    expect(bookingCount()).toBe(0);
  });

  it("shows the quick create's password once in the success state, and Done goes to the booking's day view", async () => {
    await signedInAdmin();
    const date = futureWorkday();
    const { container } = await renderBookings({ date });
    await openCreateModal();
    await fillQuickCustomer("Līga Zeme", "liga@example.com");
    const time = await pick(HAIRCUT, JANIS);
    fireEvent.change(time, { target: { value: "10:00" } });

    fireEvent.submit(container.querySelector("form")!);

    // The success state: the password, verifiable against the stored account.
    const line = await screen.findByText(/The customer's password is/);
    const password = line.parentElement!.querySelector(".bk-pass")!.textContent!;
    expect(password).toHaveLength(10);
    const user = getDb().prepare("SELECT password_hash FROM User WHERE email = 'liga@example.com'").get() as {
      password_hash: string;
    };
    expect(verifyPassword(password, user.password_hash)).toBe(true);
    const booking = getDb()
      .prepare("SELECT status FROM Booking WHERE customer_id = (SELECT id FROM User WHERE email = 'liga@example.com')")
      .get() as { status: string };
    expect(booking.status).toBe("confirmed");

    // Not navigated yet; Done closes and goes to the day view.
    expect(h.push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(h.push).toHaveBeenCalledWith(`/admin/bookings?date=${date}`);
  });
});
