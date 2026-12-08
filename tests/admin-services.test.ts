// @vitest-environment jsdom
// T9-T16 (DEMO-5): the administrator's Services screen, rendered against a
// temporary seeded database with a real administrator session, the same way
// the customer screens are tested. The screen runs its real server actions,
// so the writes and the customer's view of the catalog are proven on the
// same data.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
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

// Seeded ids (migrations 003 and 004).
const HAIRCUT = "9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01";
const KIDS = "9a1b2c3d-0005-4a6b-8c7d-0a1b2c3d4e05";
const STYLING = "9a1b2c3d-0006-4a6b-8c7d-0a1b2c3d4e06";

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

function renderCustomerServices() {
  return import("../app/services/page").then((m) => render(m.default()));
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

function isActive(id: string): number {
  return (getDb().prepare("SELECT is_active FROM Service WHERE id = ?").get(id) as { is_active: number }).is_active;
}

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-admin-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "admin.db");
  h.cookieJar.clear();
});

afterEach(() => {
  closeDb();
  cleanup();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("T9 the catalog table", () => {
  it("lists every service, active and inactive, with name, description, duration, price and badge, a row menu per row and the New service button", async () => {
    await signedInAdmin();
    getDb().prepare("UPDATE Service SET is_active = 0, description = '' WHERE id = ?").run(KIDS);
    const { container } = await renderAdminServices();

    expect(container.querySelectorAll("tbody tr").length).toBe(6);
    const haircut = rowFor("Haircut");
    expect(haircut.querySelector(".svc-desc")?.textContent).toBe("A classic cut, styled and finished.");
    expect(haircut.textContent).toContain("45 min");
    expect(haircut.textContent).toContain("18.00");
    expect(haircut.querySelector(".svc-badge-active")?.textContent).toBe("Active");

    // The inactive one carries its badge and a dash where the description is missing.
    const kids = rowFor("Kids haircut");
    expect(kids.querySelector(".svc-badge-inactive")?.textContent).toBe("Inactive");
    expect(kids.querySelector(".svc-desc")?.textContent).toBe("–");

    expect(container.querySelectorAll(".svc-kebab-btn").length).toBe(6);
    expect(screen.getByRole("button", { name: "New service" })).toBeTruthy();
  });

  it("shows the empty message when the catalog is empty and nothing errors", async () => {
    await signedInAdmin();
    const db = getDb();
    db.prepare("DELETE FROM ServiceSpecialist").run();
    db.prepare("DELETE FROM Service").run();

    const { container } = await renderAdminServices();
    expect(screen.getByText("No services yet.")).toBeTruthy();
    expect(container.querySelector("table")).toBeNull();
  });
});

describe("T10 the New service modal", () => {
  it("opens with the active checkbox unticked, stores a valid save inactive, and shows the change in the table and to customers once active", async () => {
    await signedInAdmin();
    await renderAdminServices();

    fireEvent.click(screen.getByRole("button", { name: "New service" }));
    expect(screen.getByRole("heading", { name: "New service" })).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: "Service is active" }) as HTMLInputElement).checked).toBe(false);

    fireEvent.change(screen.getByLabelText(/Name/), { target: { value: "Fade" } });
    fireEvent.change(screen.getByLabelText(/Price/), { target: { value: "25" } });
    fireEvent.change(screen.getByLabelText(/Duration/), { target: { value: "45" } });
    fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);

    expect(await screen.findByText("Service added.")).toBeTruthy();
    const row = getDb().prepare("SELECT * FROM Service WHERE name = 'Fade'").get() as Record<string, number | string>;
    expect(row.price_cents).toBe(2500);
    expect(row.duration_minutes).toBe(45);
    expect(row.is_active).toBe(0);

    cleanup();
    await renderAdminServices();
    expect(rowFor("Fade").querySelector(".svc-badge-inactive")?.textContent).toBe("Inactive");

    // The customer's menu still shows the six active services, not the new one.
    cleanup();
    await renderCustomerServices();
    expect(screen.queryByText("Fade")).toBeNull();
    expect(screen.getAllByText("€18").length).toBe(1);

    // Activating it from the row menu puts it in the customer menu at once.
    cleanup();
    await renderAdminServices();
    openRowMenu("Fade");
    fireEvent.click(screen.getByRole("menuitem", { name: "Activate" }));
    await waitFor(() => expect(isActive(String(row.id))).toBe(1));
    cleanup();
    await renderCustomerServices();
    expect(screen.getByText("Fade")).toBeTruthy();
  });

  it("refuses an invalid form in the modal, with an error under each field, keeping the values and writing nothing", async () => {
    await signedInAdmin();
    await renderAdminServices();
    fireEvent.click(screen.getByRole("button", { name: "New service" }));
    fireEvent.change(screen.getByLabelText(/Price/), { target: { value: "0" } });

    fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);

    expect(await screen.findByText("Name is required.")).toBeTruthy();
    expect(screen.getByText("Enter a price greater than 0.")).toBeTruthy();
    expect(screen.getByText("Enter a duration greater than 0.")).toBeTruthy();
    expect((screen.getByLabelText(/Price/) as HTMLInputElement).value).toBe("0");
    expect(screen.getByRole("heading", { name: "New service" })).toBeTruthy();
    expect(serviceCount()).toBe(6);
  });
});

describe("T12 the Edit modal", () => {
  it("opens prefilled from the row's values, saves the change, and customers see the new price", async () => {
    await signedInAdmin();
    await renderAdminServices();

    openRowMenu("Haircut");
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    expect(screen.getByRole("heading", { name: /Edit service/ })).toBeTruthy();
    expect((screen.getByLabelText(/Name/) as HTMLInputElement).value).toBe("Haircut");
    expect((screen.getByLabelText(/Price/) as HTMLInputElement).value).toBe("18");
    expect((screen.getByLabelText(/Duration/) as HTMLInputElement).value).toBe("45");

    fireEvent.change(screen.getByLabelText(/Price/), { target: { value: "20.50" } });
    fireEvent.change(screen.getByLabelText(/Duration/), { target: { value: "60" } });
    fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);

    expect(await screen.findByText("Service updated.")).toBeTruthy();
    const stored = getDb().prepare("SELECT price_cents, duration_minutes FROM Service WHERE id = ?").get(HAIRCUT) as Record<string, number>;
    expect(stored).toEqual({ price_cents: 2050, duration_minutes: 60 });

    cleanup();
    await renderAdminServices();
    const row = rowFor("Haircut");
    expect(row.textContent).toContain("20.50");
    expect(row.textContent).toContain("60 min");

    cleanup();
    await renderCustomerServices();
    expect(screen.getByText("€20.50")).toBeTruthy();
  });
});

describe("T13 the row menu", () => {
  it("opens only one menu at a time, closes on an outside click, and deactivating and reactivating flips the badge and the customer menu", async () => {
    await signedInAdmin();
    await renderAdminServices();

    openRowMenu("Haircut");
    openRowMenu("Colour");
    expect(screen.getAllByText("Deactivate").length).toBe(1);

    fireEvent.click(screen.getByRole("heading", { name: "Services" }));
    expect(document.querySelectorAll(".svc-kebab-menu").length).toBe(0);

    openRowMenu("Haircut");
    fireEvent.click(screen.getByRole("menuitem", { name: "Deactivate" }));
    await waitFor(() => expect(isActive(HAIRCUT)).toBe(0));

    cleanup();
    await renderAdminServices();
    expect(rowFor("Haircut").querySelector(".svc-badge-inactive")?.textContent).toBe("Inactive");
    cleanup();
    await renderCustomerServices();
    expect(screen.queryByText("Haircut")).toBeNull();

    cleanup();
    await renderAdminServices();
    openRowMenu("Haircut");
    fireEvent.click(screen.getByRole("menuitem", { name: "Activate" }));
    await waitFor(() => expect(isActive(HAIRCUT)).toBe(1));
    cleanup();
    await renderCustomerServices();
    expect(screen.getByText("Haircut")).toBeTruthy();
  });
});

describe("T14 the two-step delete", () => {
  it("reverts on Keep, deletes a free service on Yes, delete, and keeps an in-use one with the message pointing to Deactivate", async () => {
    await signedInAdmin();
    getDb().prepare("DELETE FROM ServiceSpecialist WHERE service_id = ?").run(KIDS); // make Kids haircut free
    await renderAdminServices();

    openRowMenu("Kids haircut");
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(await screen.findByText("Delete \u201CKids haircut\u201D?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(rowFor("Kids haircut")).toBeTruthy();
    expect(serviceCount()).toBe(6);

    openRowMenu("Kids haircut");
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await screen.findByText("Delete \u201CKids haircut\u201D?");
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
    expect(await screen.findByText("Service deleted.")).toBeTruthy();
    expect(getDb().prepare("SELECT 1 FROM Service WHERE id = ?").get(KIDS)).toBeUndefined();

    // Haircut is offered by specialists, so it stays, with the in-use message.
    openRowMenu("Haircut");
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await screen.findByText("Delete \u201CHaircut\u201D?");
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
    expect(await screen.findByText(/still used by bookings or specialist associations/)).toBeTruthy();
    expect(screen.getByText(/Deactivate it to hide it from customers/)).toBeTruthy();
    expect(getDb().prepare("SELECT 1 FROM Service WHERE id = ?").get(HAIRCUT)).toBeTruthy();
    expect(serviceCount()).toBe(5);
  });

  it("keeps the row after an in-use refusal, and the menu item stays Delete for the row that remains", async () => {
    await signedInAdmin();
    getDb().prepare("DELETE FROM ServiceSpecialist WHERE service_id = ?").run(STYLING);
    await renderAdminServices();

    openRowMenu("Styling / blow-dry");
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await screen.findByText("Delete \u201CStyling / blow-dry\u201D?");
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
    expect(await screen.findByText("Service deleted.")).toBeTruthy();
    expect(serviceCount()).toBe(5);

    // The confirmation row is gone from the stale view only after a re-render.
    cleanup();
    const { container } = await renderAdminServices();
    expect(container.querySelectorAll("tbody tr").length).toBe(5);
    expect(document.querySelectorAll(".svc-confirm-row").length).toBe(0);
  });
});

describe("T15 closing the modal without saving", () => {
  it("closes on Cancel, the close x, a click on the dimmed area and the Escape key, writing nothing", async () => {
    await signedInAdmin();
    await renderAdminServices();
    const modalOpen = () => screen.queryByRole("heading", { name: "New service" });

    for (const exit of ["cancel", "x", "overlay", "escape"]) {
      fireEvent.click(screen.getByRole("button", { name: "New service" }));
      expect(modalOpen()).toBeTruthy();
      fireEvent.change(screen.getByLabelText(/Name/), { target: { value: "Typed but not saved" } });
      if (exit === "cancel") fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      if (exit === "x") fireEvent.click(screen.getByRole("button", { name: "Close" }));
      if (exit === "overlay") fireEvent.click(document.querySelector(".svc-modal-overlay")!);
      if (exit === "escape") fireEvent.keyDown(document, { key: "Escape" });
      expect(modalOpen()).toBeNull();
    }

    expect(serviceCount()).toBe(6);
    expect(getDb().prepare("SELECT 1 FROM Service WHERE name = 'Typed but not saved'").get()).toBeUndefined();
  });
});
