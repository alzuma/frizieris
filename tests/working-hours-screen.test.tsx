// @vitest-environment jsdom
// T1 (selector), T7-T9, T12 (DEMO-7): the administrator's Working hours
// screen - the specialist selector, the week table and the screen's
// structure - rendered against a temporary seeded database with a real
// administrator session, the same way the Services screen is tested. T10-T11
// (the holiday and unavailable-time sections) live in
// tests/working-hours-screen-records.test.tsx, by the plan's 400-cap split.
// The screen runs its real server actions, so the writes it performs are
// the rows the availability computation reads.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { mkdtempSync, rmSync } from "node:fs";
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
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  usePathname: () => "/",
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("next/server", () => ({ connection: () => Promise.resolve({ close: vi.fn() }) }));

import { getDb, closeDb } from "../lib/db";
import { signIn } from "../lib/auth";
import { SESSION_COOKIE } from "../lib/session";

// Seeded ids (migrations 003 and 004).
const JANIS = "5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11";
const MARIS = "5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22";
const EDGARS = "5e6f7a8b-0133-4c6d-8a7e-2c3d4e5f6a33";

let dir: string;

function formData(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

async function signedInAdmin(): Promise<void> {
  await expect(
    signIn({ error: null }, formData({ email: "kristaps@example.com", password: "kristaps" })),
  ).rejects.toThrow();
}

// The page is awaited before rendering, the same way the booking screen is
// rendered in the customer tests: the element is ready, so the screen is
// fully painted when this resolves. An address naming a deleted or unknown
// specialist rejects here with the page's not-found error, and nothing is
// rendered.
function renderWorkingHours(searchParams: Record<string, string> = {}) {
  return import("../app/admin/working-hours/page")
    .then((m) => m.default({ params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) }))
    .then(render);
}

function section(heading: string): HTMLElement {
  const found = Array.from(document.querySelectorAll<HTMLElement>(".wh-section")).find(
    (s) => s.querySelector(".wh-h2")?.textContent === heading,
  );
  expect(found).toBeTruthy();
  return found!;
}

function weekRows(): HTMLTableRowElement[] {
  return Array.from(section("Weekly working hours").querySelectorAll<HTMLTableRowElement>("tbody tr"));
}

function dayRow(label: string): HTMLTableRowElement {
  const row = weekRows().find((r) => r.querySelector("td")?.textContent === label);
  expect(row).toBeTruthy();
  return row!;
}

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-working-hours-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "screen.db");
  h.cookieJar.clear();
});

afterEach(() => {
  closeDb();
  cleanup();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("T1 and T7 the specialist selector and the stored week", () => {
  it("opens on the first specialist with all seven days, Monday to Friday ticked at 09:00-18:00, and saves the whole week in one step", async () => {
    await signedInAdmin();
    const { container } = await renderWorkingHours();

    // The selector names every specialist, the first one active.
    const links = Array.from(container.querySelectorAll(".wh-who a"));
    expect(links.map((a) => a.textContent)).toEqual(["Edgars Liepa", "Jānis Ozols", "Māris Kalniņš"]);
    expect(links[0].classList.contains("active")).toBe(true);
    expect(links[0].getAttribute("href")).toBe(`/admin/working-hours?specialistId=${EDGARS}`);

    // The stored week: Monday through Friday ticked at 09:00-18:00, the
    // weekend unticked.
    const rows = weekRows();
    expect(rows.length).toBe(7);
    expect(rows.map((r) => r.querySelector("td")?.textContent)).toEqual([
      "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",
    ]);
    for (const label of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) {
      const row = dayRow(label);
      expect((row.querySelector("input[type=checkbox]") as HTMLInputElement).checked).toBe(true);
      expect((row.querySelectorAll("input[type=time]")[0] as HTMLInputElement).value).toBe("09:00");
      expect((row.querySelectorAll("input[type=time]")[1] as HTMLInputElement).value).toBe("18:00");
    }
    for (const label of ["Saturday", "Sunday"]) {
      const row = dayRow(label);
      expect((row.querySelector("input[type=checkbox]") as HTMLInputElement).checked).toBe(false);
      expect((row.querySelectorAll("input[type=time]")[0] as HTMLInputElement).value).toBe("");
    }

    // Save the whole week in one step: Tuesday moves to 10:00-16:00,
    // Friday comes out.
    const tuesday = dayRow("Tuesday");
    fireEvent.change(tuesday.querySelectorAll("input[type=time]")[0], { target: { value: "10:00" } });
    fireEvent.change(tuesday.querySelectorAll("input[type=time]")[1], { target: { value: "16:00" } });
    fireEvent.click(dayRow("Friday").querySelector("input[type=checkbox]")!);
    fireEvent.submit(screen.getByRole("button", { name: "Save week" }).closest("form")!);

    expect(await screen.findByText("Week saved.")).toBeTruthy();

    // The table the administrator is looking at shows the week that was
    // just saved, on the same rendered screen: the unticked day stays
    // unticked and the moved times read back - no navigation in between.
    expect((dayRow("Friday").querySelector("input[type=checkbox]") as HTMLInputElement).checked).toBe(false);
    expect((dayRow("Tuesday").querySelectorAll("input[type=time]")[0] as HTMLInputElement).value).toBe("10:00");
    expect((dayRow("Tuesday").querySelectorAll("input[type=time]")[1] as HTMLInputElement).value).toBe("16:00");

    const week = getDb()
      .prepare("SELECT day_of_week, start_time, end_time FROM WorkingHours WHERE specialist_id = ?")
      .all(EDGARS) as { day_of_week: number; start_time: string; end_time: string }[];
    const byDay: Record<number, string> = {};
    for (const row of week) byDay[row.day_of_week] = `${row.start_time}-${row.end_time}`;
    expect(byDay[2]).toBe("10:00-16:00");
    expect(5 in byDay).toBe(false);
  });

  it("keeps each specialist's week at its own address: switching the selector shows the other specialist's week, untouched by the first save", async () => {
    await signedInAdmin();
    // Move Edgars's Tuesday, as the other test does...
    await renderWorkingHours();
    const tuesday = dayRow("Tuesday");
    fireEvent.change(tuesday.querySelectorAll("input[type=time]")[0], { target: { value: "10:00" } });
    fireEvent.submit(screen.getByRole("button", { name: "Save week" }).closest("form")!);
    expect(await screen.findByText("Week saved.")).toBeTruthy();

    // ...and Jānis's week at his own address is the seeded one.
    cleanup();
    await renderWorkingHours({ specialistId: JANIS });
    expect(dayRow("Tuesday").querySelectorAll("input[type=time]")[0]).toBeTruthy();
    expect((dayRow("Tuesday").querySelectorAll("input[type=time]")[0] as HTMLInputElement).value).toBe("09:00");

    // And Edgars's address still carries his saved week.
    cleanup();
    await renderWorkingHours({ specialistId: EDGARS });
    expect((dayRow("Tuesday").querySelectorAll("input[type=time]")[0] as HTMLInputElement).value).toBe("10:00");
  });
});

describe("T8 an address without a matching specialist", () => {
  it("renders a not-found result for an unknown specialist and for a deleted one, never a configuration screen", async () => {
    await signedInAdmin();

    await expect(renderWorkingHours({ specialistId: "no-such-specialist" })).rejects.toThrow("NOT_FOUND");
    expect(screen.queryByText("Weekly working hours")).toBeNull();
    expect(screen.queryByText("Unavailable times")).toBeNull();

    // A specialist that was deleted after the address was written.
    cleanup();
    const db = getDb();
    db.prepare("DELETE FROM WorkingHours WHERE specialist_id = ?").run(MARIS);
    db.prepare("DELETE FROM Holiday WHERE specialist_id = ?").run(MARIS);
    db.prepare("DELETE FROM UnavailableTime WHERE specialist_id = ?").run(MARIS);
    db.prepare("DELETE FROM ServiceSpecialist WHERE specialist_id = ?").run(MARIS);
    db.prepare("DELETE FROM Specialist WHERE id = ?").run(MARIS);

    await expect(renderWorkingHours({ specialistId: MARIS })).rejects.toThrow("NOT_FOUND");
    expect(screen.queryByText("Weekly working hours")).toBeNull();
    expect(screen.queryByText("Holidays")).toBeNull();
  });
});

describe("T9 the week table checks", () => {
  it("refuses an inverted day in place, with the error under the invalid field and the values kept, writing nothing", async () => {
    await signedInAdmin();
    await renderWorkingHours();
    const before = getDb()
      .prepare("SELECT COUNT(*) AS n FROM WorkingHours WHERE specialist_id = ?")
      .get(EDGARS) as { n: number };

    const saturday = dayRow("Saturday");
    fireEvent.click(saturday.querySelector("input[type=checkbox]")!);
    fireEvent.change(saturday.querySelectorAll("input[type=time]")[0], { target: { value: "18:00" } });
    fireEvent.change(saturday.querySelectorAll("input[type=time]")[1], { target: { value: "09:00" } });
    fireEvent.submit(screen.getByRole("button", { name: "Save week" }).closest("form")!);

    expect(await screen.findByText("The from time must be before the to time.")).toBeTruthy();
    expect((saturday.querySelectorAll("input[type=time]")[0] as HTMLInputElement).value).toBe("18:00");
    expect((saturday.querySelectorAll("input[type=time]")[1] as HTMLInputElement).value).toBe("09:00");
    const after = getDb()
      .prepare("SELECT COUNT(*) AS n FROM WorkingHours WHERE specialist_id = ?")
      .get(EDGARS) as { n: number };
    expect(after.n).toBe(before.n);
  });

  it("refuses a ticked day without its times, naming the missing field", async () => {
    await signedInAdmin();
    await renderWorkingHours();

    fireEvent.click(dayRow("Sunday").querySelector("input[type=checkbox]")!);
    fireEvent.submit(screen.getByRole("button", { name: "Save week" }).closest("form")!);

    const errors = await screen.findAllByText("Every working day needs both a from and a to time.");
    expect(errors.length).toBeGreaterThanOrEqual(1);
    const before = getDb()
      .prepare("SELECT COUNT(*) AS n FROM WorkingHours WHERE specialist_id = ?")
      .get(EDGARS) as { n: number };
    expect(before.n).toBe(5);
  });

  it("shows a server refusal above the table, keeping the entered values", async () => {
    await signedInAdmin();
    await renderWorkingHours();

    // The session dies between the render and the save.
    h.cookieJar.delete(SESSION_COOKIE);
    const monday = dayRow("Monday");
    fireEvent.change(monday.querySelectorAll("input[type=time]")[0], { target: { value: "08:00" } });
    fireEvent.submit(screen.getByRole("button", { name: "Save week" }).closest("form")!);

    expect(await screen.findByText("Only an administrator can manage working hours.")).toBeTruthy();
    expect((monday.querySelectorAll("input[type=time]")[0] as HTMLInputElement).value).toBe("08:00");
    const stored = getDb()
      .prepare("SELECT start_time FROM WorkingHours WHERE specialist_id = ? AND day_of_week = 1")
      .get(EDGARS) as { start_time: string };
    expect(stored.start_time).toBe("09:00");
  });
});

describe("T12 the screen structure", () => {
  it("shows the selector, the immediacy note, the seven-day week table with Day / Works / From / To, and the two sections in the mock's order", async () => {
    await signedInAdmin();
    const { container } = await renderWorkingHours();

    // The selector: one link per specialist.
    const nav = container.querySelector(".wh-who");
    expect(nav).toBeTruthy();
    expect(nav?.querySelectorAll("a").length).toBe(3);

    // The note that changes take effect at once.
    expect(screen.getByText("Changes take effect in the booking calendar immediately")).toBeTruthy();

    // The week table: the four headers and the seven days.
    const weekTable = container.querySelector(".wh-section .svc-table")!;
    expect(Array.from(weekTable.querySelectorAll("thead th")).map((th) => th.textContent)).toEqual([
      "Day",
      "Works",
      "From",
      "To",
    ]);
    expect(weekTable.querySelectorAll("tbody tr").length).toBe(7);

    // The three section headings, in the mock's order.
    const h2s = Array.from(container.querySelectorAll(".wh-h2")).map((h) => h.textContent);
    expect(h2s).toEqual(["Weekly working hours", "Holidays", "Unavailable times"]);
  });
});
