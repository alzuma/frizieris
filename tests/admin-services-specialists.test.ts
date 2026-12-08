// @vitest-environment jsdom
// DEMO-6 (P3): the Services screen gains the specialist side.
//
//   T14  the table gets a Specialists column between Status and Actions:
//        one tag per associated specialist, in name order, and "None"
//        when the service has no associations
//   T15  "Manage specialists" in the row menu opens a dialog with every
//        specialist of the cabinet - including one who offers nothing
//        yet, inactive ones marked - pre-checked to the current
//        associations; saving replaces the checked set and toasts
//        "Specialists updated." - the checked set may be empty
//   T16  the delete refusal now names both keepers - bookings and
//        specialist associations - and points to deactivating or to
//        removing the associations, while a service with neither is
//        deleted as before
//
// Harness: the same jsdom + mocked next/headers + real migrations +
// signed-in administrator as tests/admin-services.test.ts, because this is
// the Services screen with a new column and a new dialog.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  usePathname: () => "/",
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("next/server", () => ({ connection: () => Promise.resolve({ close: vi.fn() }) }));

import { getDb, closeDb } from "../lib/db";
import { signIn } from "../lib/auth";
import { createSpecialist } from "../lib/specialists";

// Seeded ids (migrations 003 and 004).
const HAIRCUT = "9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01";
const STYLING = "9a1b2c3d-0006-4a6b-8c7d-0a1b2c3d4e06";
const EDGARS = "5e6f7a8b-0133-4c6d-8a7e-2c3d4e5f6a33";
const MARIS = "5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22";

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

function renderAdminServices() {
  return import("../app/admin/services/page").then((m) => render(m.default()));
}

function rowFor(name: string): HTMLElement {
  const rows = Array.from(document.querySelectorAll<HTMLElement>("tbody tr"));
  const row = rows.find((r) => r.querySelector(".svc-name")?.textContent === name);
  expect(row).toBeTruthy();
  return row!;
}

function openRowMenu(name: string): void {
  fireEvent.click(screen.getByRole("button", { name: `Row actions for ${name}` }));
}

function serviceCount(): number {
  return (getDb().prepare("SELECT COUNT(*) AS n FROM Service").get() as { n: number }).n;
}

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-srv-specs-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "admin.db");
  h.cookieJar.clear();
});

afterEach(() => {
  closeDb();
  cleanup();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

// T15 ----------------------------------------------------------------
describe("the Specialists column of the Services screen", () => {
  it("lists the associated specialists per service, in name order, and None for a service with none", async () => {
    await signedInAdmin();
    // A service nobody offers, so the column can show its empty state.
    getDb()
      .prepare(
        "INSERT INTO Service (id, name, description, duration_minutes, price_cents, is_active) " +
          "VALUES ('f0f1f2f3-aaaa-4bbb-8ccc-000000000001', 'Test service', 'x', 30, 500, 1)",
      )
      .run();
    const { container } = await renderAdminServices();

    const head = Array.from(container.querySelectorAll(".svc-table thead th")).map((th) =>
      th.textContent?.trim(),
    );
    expect(head).toContain("Specialists");
    expect(head.indexOf("Specialists")).toBe(head.indexOf("Actions") - 1);

    const haircut = rowFor("Haircut");
    expect(Array.from(haircut.querySelectorAll(".sp-tag")).map((t) => t.textContent)).toEqual([
      "Edgars Liepa",
      "J\u0101nis Ozols",
      "M\u0101ris Kalni\u0146\u0161",
    ]);

    const testService = rowFor("Test service");
    expect(testService.textContent).toContain("None");
  });
});

// T15 ----------------------------------------------------------------
describe("the Manage specialists dialog", () => {
  it("lists every specialist of the cabinet - including one who offers nothing yet, marks inactive ones, pre-checks the current associations, and replaces the set on save", async () => {
    await signedInAdmin();
    // Edgars is inactive, so the dialog must mark him as such.
    getDb().prepare("UPDATE Specialist SET is_active = 0 WHERE id = ?").run(EDGARS);
    // A specialist nobody offers yet: he still appears in the dialog,
    // unchecked.
    const created = await createSpecialist(
      { ok: false, error: null },
      formData({ fullName: "Rūta Bērze", email: "ruta@example.com", password: "ruta1234", bio: "", active: "on" }),
    );
    expect(created.ok).toBe(true);
    await renderAdminServices();

    openRowMenu("Styling / blow-dry");
    fireEvent.click(
      screen.getByRole("menuitem", { name: "Manage specialists" }),
    );
    expect(screen.getByText("Specialists \u00B7 Styling / blow-dry")).toBeTruthy();
    expect(screen.getByText("Specialists who offer this service")).toBeTruthy();

    const boxes = Array.from(
      screen.getByRole("dialog").querySelectorAll<HTMLInputElement>("input[type='checkbox']"),
    );
    // All four specialists, in name order.
    expect(boxes.length).toBe(4);
    const names = boxes.map((b) => b.closest("label")!.textContent!.trim());
    expect(names[0]).toContain("Edgars Liepa");
    expect(names[0]).toContain("(inactive)");
    expect(names[1]).toContain("J\u0101nis Ozols");
    expect(names[2]).toContain("M\u0101ris Kalni\u0146\u0161");
    expect(names[3]).toContain("R\u016Bta B\u0113rze");
    // Pre-checked: Janis and Maris offer Styling; Edgars and Rūta do not.
    expect(boxes.map((b) => b.checked)).toEqual([false, true, true, false]);

    // Check Edgars, uncheck Janis, and save.
    fireEvent.click(boxes[0]);
    fireEvent.click(boxes[1]);
    fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);
    await screen.findByText("Specialists updated.");

    const assoc = getDb()
      .prepare(
        "SELECT specialist_id FROM ServiceSpecialist WHERE service_id = ? ORDER BY specialist_id",
      )
      .all(STYLING) as { specialist_id: string }[];
    expect(assoc.map((a) => a.specialist_id)).toEqual([MARIS, EDGARS]);
    expect(
      (
        getDb()
          .prepare("SELECT COUNT(*) n FROM ServiceSpecialist WHERE service_id = ?")
          .get(STYLING) as { n: number }
      ).n,
    ).toBe(2);

    // Reopen: the new set is pre-checked. The save revalidated the page, so
    // the screen renders it again with fresh data, as Next does after the
    // action.
    cleanup();
    await renderAdminServices();
    openRowMenu("Styling / blow-dry");
    fireEvent.click(screen.getByRole("menuitem", { name: "Manage specialists" }));
    const boxes2 = Array.from(
      screen.getByRole("dialog").querySelectorAll<HTMLInputElement>("input[type='checkbox']"),
    );
    expect(boxes2.map((b) => b.checked)).toEqual([true, false, true, false]);

    // The checked set may be empty: uncheck the rest and save.
    fireEvent.click(boxes2[0]);
    fireEvent.click(boxes2[2]);
    fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);
    await screen.findByText("Specialists updated.");
    expect(serviceCount()).toBe(6);
    expect(
      (
        getDb()
          .prepare("SELECT COUNT(*) n FROM ServiceSpecialist WHERE service_id = ?")
          .get(STYLING) as { n: number }
      ).n,
    ).toBe(0);
  });
});

// T16 ----------------------------------------------------------------
describe("the service delete refusal after DEMO-6", () => {
  it("names bookings and specialist associations, and still deletes a service with neither", async () => {
    await signedInAdmin();
    await renderAdminServices();

    // Haircut is offered by three specialists: the refusal names both
    // keepers and points to the two ways out.
    openRowMenu("Haircut");
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await screen.findByText("Delete \u201CHaircut\u201D?");
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
    expect(
      await screen.findByText(
        "This service is still used by bookings or specialist associations. Deactivate it to hide it from customers, or remove its specialist associations first.",
      ),
    ).toBeTruthy();
    expect(getDb().prepare("SELECT 1 FROM Service WHERE id = ?").get(HAIRCUT)).toBeTruthy();

    // A brand-new service has no bookings and no associations: it deletes.
    fireEvent.click(screen.getByRole("button", { name: "New service" }));
    await screen.findByRole("heading", { name: "New service" });
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Test clip" } });
    fireEvent.change(screen.getByLabelText(/^Duration/), { target: { value: "30" } });
    fireEvent.change(screen.getByLabelText(/^Price/), { target: { value: "5.00" } });
    fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);
    await screen.findByText("Service added.");

    // The save revalidated the page: render it again with the new row.
    cleanup();
    await renderAdminServices();

    const clipRow = rowFor("Test clip");
    fireEvent.click(clipRow.querySelector(".svc-kebab-btn")!);
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await screen.findByText("Delete \u201CTest clip\u201D?");
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
    expect(await screen.findByText("Service deleted.")).toBeTruthy();
    expect(serviceCount()).toBe(6);
  });
});
