// @vitest-environment jsdom
// T12-T15 and T17: the four customer screens, rendered against a temporary
// seeded database with a real session, the same way the auth screens are
// tested. The wizard runs its real server actions (availability, booking)
// against that database, so the screens are proven on the data the flow
// ships with.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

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

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
  usePathname: () => "/",
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("next/server", () => ({ connection: () => Promise.resolve({ close: vi.fn() }) }));

import { getDb, closeDb } from "../lib/db";
import { createAccount, signIn } from "../lib/auth";

// Seeded catalog ids (migrations/004).
const HAIRCUT = "9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01";
const KIDS = "9a1b2c3d-0005-4a6b-8c7d-0a1b2c3d4e05";
const COLOUR = "9a1b2c3d-0004-4a6b-8c7d-0a1b2c3d4e04";
const JANIS = "5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11";
const MARIS = "5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22";
const EDGARS = "5e6f7a8b-0133-4c6d-8a7e-2c3d4e5f6a33";

let dir: string;
const DAY = 86_400_000;

function formData(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

function inDays(days: number): string {
  return new Date(Date.now() + days * DAY).toISOString();
}

async function signedInCustomer(email: string): Promise<string> {
  const password = "pass1234";
  await expect(
    createAccount(
      { error: null },
      formData({ fullName: "Test Customer", email, password, confirmPassword: password }),
    ),
  ).rejects.toThrow();
  await expect(
    signIn({ error: null }, formData({ email, password, requestedPath: "" })),
  ).rejects.toThrow();
  const row = getDb().prepare("SELECT id FROM User WHERE email = ?").get(email) as { id: string };
  return row.id;
}

function renderServices() {
  return import("../app/services/page").then((m) => render(m.default()));
}

function renderBook(searchParams: Record<string, string> = {}) {
  return import("../app/book/page")
    .then((m) => m.default({ params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) }))
    .then(render);
}

function renderBookings() {
  return import("../app/bookings/page").then((m) => m.default()).then(render);
}

function clickChoiceByTitle(title: string): void {
  const el = screen.getByText(title, { exact: true });
  fireEvent.click(el.closest("button")!);
}

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-screen-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "screen.db");
  h.cookieJar.clear();
});

afterEach(() => {
  closeDb();
  cleanup();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("T12 the services screen", () => {
  it("lists only active services with name, duration, price and a Book link, and shows an empty state when the catalog is empty", async () => {
    let rendered = await renderServices();
    const container = rendered.container;

    expect(container.querySelectorAll(".service-card").length).toBe(6);
    expect(screen.getByText("Haircut")).toBeTruthy();
    expect(screen.getByText("€18")).toBeTruthy();
    expect(screen.getByText("45 min")).toBeTruthy();

    // Every card's Book link points at the wizard with that service selected.
    const haircutCard = Array.from(container.querySelectorAll(".service-card")).find((c) =>
      c.textContent?.includes("Haircut"),
    )!;
    const link = haircutCard.querySelector("a") as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe(`/book?service=${HAIRCUT}`);

    // Inactive services are hidden: drop one and a fresh render has five.
    getDb().prepare("UPDATE Service SET is_active = 0 WHERE id = ?").run(HAIRCUT);
    cleanup();
    rendered = await renderServices();
    expect(rendered.container.querySelectorAll(".service-card").length).toBe(5);

    // An empty catalog renders the empty state.
    getDb().prepare("UPDATE Service SET is_active = 0").run();
    cleanup();
    await renderServices();
    expect(screen.queryByText("No services are available right now.")).toBeTruthy();
  });
});

describe("T13 the wizard's specialist step", () => {
  it("lists only the active specialists who offer the chosen service, and shows an empty state when none do", async () => {
    // Colour is offered by Māris alone in the seeded catalog.
    await renderBook({ service: COLOUR });

    expect(screen.getByRole("heading", { level: 1, name: "Choose a specialist" })).toBeTruthy();
    expect(screen.getByText("Māris Kalniņš")).toBeTruthy();
    expect(screen.queryByText("Jānis Ozols")).toBeNull();
    expect(screen.queryByText("Edgars Liepa")).toBeNull();

    // Deactivate the only person who offers Kids haircut: an empty state.
    getDb().prepare("UPDATE Specialist SET is_active = 0 WHERE id = ?").run(EDGARS);
    await renderBook({ service: KIDS });
    expect(screen.getByText("No specialists offer Kids haircut right now.")).toBeTruthy();
  });
});

describe("T14 the wizard's time step and confirmation", () => {
  async function reachTimeStep() {
    const { container } = await renderBook();
    expect(screen.getByRole("heading", { level: 1, name: "Choose a service" })).toBeTruthy();
    clickChoiceByTitle("Haircut");
    expect(screen.getByRole("heading", { level: 1, name: "Choose a specialist" })).toBeTruthy();
    clickChoiceByTitle("Jānis Ozols");
    await screen.findByRole("heading", { level: 1, name: "Choose a date and time" });
    return { container };
  }

  it("fills the summary from a chosen day and slot, and confirming shows the success view with the booking stored", async () => {
    await signedInCustomer("booker@example.com");
    const { container } = await reachTimeStep();

    const dayButtons = Array.from(container.querySelectorAll(".cal-grid button"));
    expect(dayButtons.length).toBeGreaterThan(0);
    fireEvent.click(dayButtons[0]);

    const slots = await waitFor(() => {
      const s = Array.from(container.querySelectorAll(".slot"));
      expect(s.length).toBeGreaterThan(0);
      return s;
    });
    fireEvent.click(slots[0]);
    const chosenTime = slots[0].textContent;

    const confirm = screen.getByRole("button", { name: /Confirm booking/ });
    expect((confirm as HTMLButtonElement).disabled).toBe(false);
    fireEvent.submit(confirm.closest("form")!);

    await screen.findByRole("heading", { level: 1, name: /booked in/ });
    expect(screen.getByText(`Haircut with Jānis Ozols`)).toBeTruthy();
    expect(container.textContent).toContain(`${chosenTime}`);

    const { n } = getDb()
      .prepare("SELECT COUNT(*) AS n FROM Booking WHERE status = 'confirmed'")
      .get() as { n: number };
    expect(n).toBe(1);
  });

  it("shows the conflict answer on the time step and stores nothing when the slot was taken in the same moment", async () => {
    const custId = await signedInCustomer("racer@example.com");
    const { container } = await reachTimeStep();

    const dayButtons = Array.from(container.querySelectorAll(".cal-grid button"));
    fireEvent.click(dayButtons[0]);
    const slots = await waitFor(() => {
      const s = Array.from(container.querySelectorAll(".slot"));
      expect(s.length).toBeGreaterThan(0);
      return s;
    });
    fireEvent.click(slots[0]);

    // Someone books this very slot before the confirmation lands.
    const start = (container.querySelector('input[name="startUtc"]') as HTMLInputElement).value;
    const end = new Date(Date.parse(start) + 45 * 60_000).toISOString();
    getDb()
      .prepare(
        "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('blk', ?, ?, ?, ?, ?, 'confirmed')",
      )
      .run(custId, HAIRCUT, JANIS, start, end);

    fireEvent.submit(screen.getByRole("button", { name: /Confirm booking/ }).closest("form")!);

    await screen.findByText(/was just taken/);
    expect(screen.queryByRole("heading", { level: 1, name: /booked in/ })).toBeNull();
    const { n } = getDb()
      .prepare("SELECT COUNT(*) AS n FROM Booking WHERE specialist_id = ?")
      .get(JANIS) as { n: number };
    expect(n).toBe(1);
  });
});

describe("T15 my bookings", () => {
  function seedBookings(custId: string) {
    const db = getDb();
    const ins = db.prepare(
      "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status, cancelled_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const later = (days: number, min: number) => new Date(Date.parse(inDays(days)) + min * 60_000).toISOString();
    ins.run("up1", custId, HAIRCUT, JANIS, inDays(3), later(3, 45), "confirmed", null);
    ins.run("cn1", custId, COLOUR, MARIS, inDays(5), later(5, 90), "cancelled", inDays(4));
    ins.run("pa1", custId, HAIRCUT, JANIS, inDays(-2), later(-2, 45), "confirmed", null);
  }

  it("lists only the session customer's bookings, upcoming first, Cancel only on confirmed future ones, Book again on cancelled ones", async () => {
    const otherId = await signedInCustomer("other@example.com");
    const custId = await signedInCustomer("viewer@example.com");
    seedBookings(custId);
    // A booking of someone else must not appear.
    getDb()
      .prepare(
        "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('oth', ?, ?, ?, ?, ?, 'confirmed')",
      )
      .run(otherId, KIDS, EDGARS, inDays(3), inDays(4));

    const { container } = await renderBookings();
    const cards = Array.from(container.querySelectorAll(".booking-card"));
    expect(cards.length).toBe(3);

    // Upcoming first, and it is the only one offered a Cancel.
    expect(container.querySelectorAll(".btn-cancel").length).toBe(1);
    expect(cards[0].querySelector(".btn-cancel")).toBeTruthy();
    expect(screen.getAllByText("Confirmed").length).toBe(2);
    expect(screen.getByText("Cancelled")).toBeTruthy();

    // The cancelled one offers "Book again", reopening the wizard preselected.
    const cancelledCard = cards.find((c) => c.textContent?.includes("Cancelled"))!;
    const again = cancelledCard.querySelector("a") as HTMLAnchorElement;
    expect(again.getAttribute("href")).toBe(`/book?service=${COLOUR}`);

    // A cancel is reflected in the list.
    fireEvent.submit(screen.getByRole("button", { name: /Cancel booking/ }).closest("form")!);
    await waitFor(() => {
      expect((getDb().prepare("SELECT status FROM Booking WHERE id = 'up1'").get() as { status: string }).status).toBe("cancelled");
    });
    cleanup();
    const again2 = await renderBookings();
    expect(again2.container.querySelectorAll(".btn-cancel").length).toBe(0);
    expect(screen.getAllByText("Cancelled").length).toBe(2);
  });
});

describe("T17 the mobile reflow", () => {
  it("reflows the content grids to a single column and keeps the structural grids at the shell breakpoint", () => {
    const css = readFileSync(path.join(__dirname, "..", "app", "booking.css"), "utf8");
    const media = css.match(/@media[^{]*860px[^{]*\{[\s\S]*?\n\}/);
    expect(media).toBeTruthy();
    const block = media![0];

    // The content grids and the booking cards collapse to a single column.
    for (const sel of [".time-grid", ".service-grid", ".booking-card"]) {
      expect(block).toContain(sel);
    }
    expect(block).toContain("grid-template-columns: 1fr");

    // The structural grids - the seven-day calendar and the slot picker - keep
    // their columns: the mobile block leaves them untouched and their base
    // rules stay multi-column.
    expect(block).not.toContain(".slot-grid");
    expect(block).not.toContain(".cal-grid");
    expect(css).toMatch(/\.slot-grid\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*1fr\)/);
    expect(css).toMatch(/\.cal-grid\s*\{[^}]*grid-template-columns:\s*repeat\(7,\s*1fr\)/);
  });
});
