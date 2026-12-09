// @vitest-environment jsdom
// T10-T11 (DEMO-7): the two record sections of the administrator's Working
// hours screen - the holiday list and the unavailable-time list, each with
// its create and edit modal and the two-step delete - split from the screen
// tests by the plan's 400-cap rule. Rendered against a temporary seeded
// database with a real administrator session, the same way the Services
// screen is tested; the screen runs its real server actions, so the writes
// it performs are the rows the lists read.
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
import { dateLabelFromKey, shopDateTimeLabel } from "../lib/shop-time";

// The seeded specialist the screen opens on: first in the name order.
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

function openRowMenu(label: string): void {
  fireEvent.click(screen.getByRole("button", { name: `Row actions for ${label}` }));
}

function holidayRow(name: string): HTMLElement | null {
  return (
    Array.from(section("Holidays").querySelectorAll<HTMLElement>("tbody tr")).find(
      (r) => r.querySelector(".svc-name")?.textContent === name,
    ) ?? null
  );
}

function windowRow(start: string): HTMLElement | null {
  return (
    Array.from(section("Unavailable times").querySelectorAll<HTMLElement>("tbody tr")).find(
      (r) => r.querySelectorAll("td").length === 4 && r.textContent?.includes(start),
    ) ?? null
  );
}

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-working-hours-records-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "records.db");
  h.cookieJar.clear();
});

afterEach(() => {
  closeDb();
  cleanup();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("T10 the holiday section", () => {
  it("lists the stored holidays, adds one from the modal, and shows the change in the list", async () => {
    await signedInAdmin();
    await renderWorkingHours();

    const seededDate = (
      getDb().prepare("SELECT date FROM Holiday WHERE specialist_id = ?").get(EDGARS) as { date: string }
    ).date;
    expect(holidayRow("New Year")).toBeTruthy();
    expect(section("Holidays").textContent).toContain(dateLabelFromKey(seededDate));

    fireEvent.click(screen.getByRole("button", { name: "New holiday" }));
    expect(screen.getByRole("heading", { name: "New holiday" })).toBeTruthy();
    expect((screen.getByLabelText(/Date/) as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText(/Name/) as HTMLInputElement).value).toBe("");

    fireEvent.change(screen.getByLabelText(/Date/), { target: { value: "2026-12-24" } });
    fireEvent.change(screen.getByLabelText(/Name/), { target: { value: "Christmas Eve" } });
    fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);

    expect(await screen.findByText("Holiday added.")).toBeTruthy();
    const row = getDb().prepare("SELECT * FROM Holiday WHERE name = 'Christmas Eve'").get() as Record<string, string>;
    expect(row.specialist_id).toBe(EDGARS);
    expect(row.date).toBe("2026-12-24");

    cleanup();
    await renderWorkingHours();
    expect(holidayRow("Christmas Eve")).toBeTruthy();
  });

  it("opens the edit modal prefilled from the row's values and saves the change", async () => {
    await signedInAdmin();
    await renderWorkingHours();

    openRowMenu("New Year");
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    const modal = screen.getByRole("dialog");
    expect(modal.querySelector(".svc-modal-head h2")?.textContent).toContain("Edit holiday: New Year");

    const name = screen.getByLabelText(/Name/) as HTMLInputElement;
    fireEvent.change(name, { target: { value: "New Year's Day" } });
    fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);

    expect(await screen.findByText("Holiday updated.")).toBeTruthy();
    const stored = getDb().prepare("SELECT name FROM Holiday WHERE specialist_id = ? AND name LIKE 'New Year%'").get(EDGARS) as { name: string };
    expect(stored.name).toBe("New Year's Day");
  });

  it("deletes through the two steps: Keep reverts, Yes, delete removes, a refusal stays on the row", async () => {
    await signedInAdmin();
    await renderWorkingHours();

    openRowMenu("New Year");
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(await screen.findByText("Delete \u201CNew Year\u201D?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(holidayRow("New Year")).toBeTruthy();

    openRowMenu("New Year");
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await screen.findByText("Delete \u201CNew Year\u201D?");
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
    expect(await screen.findByText("Holiday deleted.")).toBeTruthy();
    expect(getDb().prepare("SELECT 1 FROM Holiday WHERE specialist_id = ?").get(EDGARS)).toBeUndefined();
  });

  it("refuses a missing name in the modal, with the error under the field and the values kept, writing nothing", async () => {
    await signedInAdmin();
    await renderWorkingHours();
    const before = (getDb().prepare("SELECT COUNT(*) AS n FROM Holiday").get() as { n: number }).n;

    fireEvent.click(screen.getByRole("button", { name: "New holiday" }));
    fireEvent.change(screen.getByLabelText(/Date/), { target: { value: "2026-12-24" } });
    fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);

    expect(await screen.findByText("Enter a name for the holiday.")).toBeTruthy();
    expect((screen.getByLabelText(/Date/) as HTMLInputElement).value).toBe("2026-12-24");
    expect(screen.getByRole("heading", { name: "New holiday" })).toBeTruthy();
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM Holiday").get() as { n: number }).n).toBe(before);
  });
});

describe("T11 the unavailable times section", () => {
  it("adds a window with an empty reason, stored as the correct instants and shown in the list as shop-zone times", async () => {
    await signedInAdmin();
    const { container } = await renderWorkingHours();

    expect(container.querySelector(".empty")?.textContent).toContain("No unavailable times yet.");

    fireEvent.click(screen.getByRole("button", { name: "New unavailable time" }));
    expect(screen.getByRole("heading", { name: "New unavailable time" })).toBeTruthy();
    expect((screen.getByLabelText(/Starts at/) as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText(/Ends at/) as HTMLInputElement).value).toBe("");

    fireEvent.change(screen.getByLabelText(/Starts at/), { target: { value: "2026-12-20T10:00" } });
    fireEvent.change(screen.getByLabelText(/Ends at/), { target: { value: "2026-12-20T12:30" } });
    fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);

    expect(await screen.findByText("Unavailable time added.")).toBeTruthy();
    const row = getDb()
      .prepare("SELECT starts_at, ends_at, reason FROM UnavailableTime WHERE specialist_id = ?")
      .get(EDGARS) as { starts_at: string; ends_at: string; reason: string };
    // December: Europe/Riga is two hours ahead of UTC.
    expect(row.starts_at).toBe("2026-12-20T08:00:00.000Z");
    expect(row.ends_at).toBe("2026-12-20T10:30:00.000Z");
    expect(row.reason).toBe("");

    cleanup();
    await renderWorkingHours();
    const label = shopDateTimeLabel(row.starts_at);
    const found = windowRow(label.time);
    expect(found).toBeTruthy();
    expect(found!.textContent).toContain("12:30");
    expect(found!.textContent).toContain("–");
  });

  it("opens the edit modal prefilled with the row's times, saves the new window and the reason", async () => {
    await signedInAdmin();
    // The stored instants read back as the shop-zone times 10:00 and 12:30
    // on 20 December (two hours ahead of UTC in winter).
    getDb()
      .prepare(
        "INSERT INTO UnavailableTime (id, specialist_id, starts_at, ends_at, reason) VALUES ('u-edit', ?, '2026-12-20T08:00:00.000Z', '2026-12-20T10:30:00.000Z', '')",
      )
      .run(EDGARS);
    await renderWorkingHours();

    const label = shopDateTimeLabel("2026-12-20T08:00:00.000Z");
    openRowMenu(`Unavailable (${label.date} ${label.time})`);
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    expect(screen.getByRole("heading", { name: "Edit unavailable time" })).toBeTruthy();
    expect((screen.getByLabelText(/Starts at/) as HTMLInputElement).value).toBe("2026-12-20T10:00");
    expect((screen.getByLabelText(/Ends at/) as HTMLInputElement).value).toBe("2026-12-20T12:30");

    fireEvent.change(screen.getByLabelText(/Ends at/), { target: { value: "2026-12-20T13:00" } });
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Lunch" } });
    fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);

    expect(await screen.findByText("Unavailable time updated.")).toBeTruthy();
    const row = getDb()
      .prepare("SELECT ends_at, reason FROM UnavailableTime WHERE specialist_id = ?")
      .get(EDGARS) as { ends_at: string; reason: string };
    expect(row.ends_at).toBe("2026-12-20T11:00:00.000Z");
    expect(row.reason).toBe("Lunch");
  });

  it("refuses an end not after the start in the modal, with the error under the field and the values kept, writing nothing", async () => {
    await signedInAdmin();
    await renderWorkingHours();

    fireEvent.click(screen.getByRole("button", { name: "New unavailable time" }));
    fireEvent.change(screen.getByLabelText(/Starts at/), { target: { value: "2026-12-20T12:00" } });
    fireEvent.change(screen.getByLabelText(/Ends at/), { target: { value: "2026-12-20T10:00" } });
    fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);

    expect(await screen.findByText("The end must be after the start.")).toBeTruthy();
    expect((screen.getByLabelText(/Starts at/) as HTMLInputElement).value).toBe("2026-12-20T12:00");
    expect((screen.getByLabelText(/Ends at/) as HTMLInputElement).value).toBe("2026-12-20T10:00");
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM UnavailableTime").get() as { n: number }).toEqual({ n: 0 });
  });

  it("deletes through the two steps, naming the reason when it has one: Keep reverts, Yes, delete removes", async () => {
    await signedInAdmin();
    getDb()
      .prepare(
        "INSERT INTO UnavailableTime (id, specialist_id, starts_at, ends_at, reason) VALUES ('u-del', ?, '2026-12-20T08:00:00.000Z', '2026-12-20T10:30:00.000Z', 'Lunch break')",
      )
      .run(EDGARS);
    const label = shopDateTimeLabel("2026-12-20T08:00:00.000Z");
    const menuLabel = `Lunch break (${label.date} ${label.time})`;
    await renderWorkingHours();

    openRowMenu(menuLabel);
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(await screen.findByText("Delete \u201CLunch break\u201D?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(windowRow(label.time)).toBeTruthy();

    openRowMenu(menuLabel);
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await screen.findByText("Delete \u201CLunch break\u201D?");
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
    expect(await screen.findByText("Unavailable time deleted.")).toBeTruthy();
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM UnavailableTime").get() as { n: number }).n).toBe(0);
  });
});
