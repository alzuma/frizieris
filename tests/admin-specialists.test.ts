// @vitest-environment jsdom
// T7-T13 (DEMO-6): the administrator's Specialists screen, rendered against
// a temporary seeded database with a real administrator session, the same
// way the Services screen is tested. The screen runs its real server
// actions, so the writes are proven on the same data.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";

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

import { getDb, closeDb } from "@/lib/db";
import { createAccount, signIn } from "@/lib/auth";
import { verifyPassword } from "@/lib/password";
import { SESSION_COOKIE } from "@/lib/session";
import { proxy } from "@/proxy";

// Seeded ids (migrations 003 and 004).
const HAIRCUT = "9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01";
const BEARD = "9a1b2c3d-0002-4a6b-8c7d-0a1b2c3d4e02";
const COLOUR = "9a1b2c3d-0004-4a6b-8c7d-0a1b2c3d4e04";
const KIDS = "9a1b2c3d-0005-4a6b-8c7d-0a1b2c3d4e05";
const STYLING = "9a1b2c3d-0006-4a6b-8c7d-0a1b2c3d4e06";
const JANIS = "5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11";
const MARIS = "5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22";
const EDGARS = "5e6f7a8b-0133-4c6d-8a7e-2c3d4e5f6a33";

let dir: string;
const NONE = { error: null };
const DAY = 86_400_000;

function formData(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

function rows(container: HTMLElement): HTMLTableRowElement[] {
  return Array.from(container.querySelectorAll<HTMLTableRowElement>(".svc-table tbody tr"));
}

function kebab(container: HTMLElement, name: string, label: string): HTMLButtonElement {
  const row = rows(container).find((r) => r.textContent?.includes(name))!;
  fireEvent.click(row.querySelector(".svc-kebab-btn")!);
  return Array.from(row.querySelectorAll<HTMLButtonElement>(".svc-kebab-item")).find(
    (b) => b.textContent === label,
  )!;
}

// The two-step delete confirmation row has no kebab; its buttons sit in the
// row that replaced the specialist's own.
function confirmButton(container: HTMLElement, name: string, label: string): HTMLButtonElement {
  const row = rows(container).find((r) => r.textContent?.includes(name))!;
  return Array.from(row.querySelectorAll<HTMLButtonElement>("button")).find(
    (b) => b.textContent === label,
  )!;
}
function tags(row: Element): string[] {
  return Array.from(row.querySelectorAll(".sp-tag")).map((t) => t.textContent);
}

async function signedInAdmin(): Promise<void> {
  await expect(signIn(NONE, formData({ email: "kristaps@example.com", password: "kristaps" }))).rejects.toThrow();
}

async function renderAdmin() {
  return import("../app/admin/specialists/page").then((m) => render(m.default()));
}

// Create a specialist through the real New dialog, so later tests start
// from the screen's own work.
async function createViaDialog(
  name: string,
  email: string,
  opts: { password?: string; bio?: string; services?: string[]; active?: boolean } = {},
): Promise<void> {
  const password = opts.password ?? "pass1234";
  await renderAdmin();
  fireEvent.click(screen.getByRole("button", { name: "New specialist" }));
  await screen.findByRole("heading", { level: 2, name: "New specialist" });
  fireEvent.change(screen.getByLabelText(/^Full name/), { target: { value: name } });
  fireEvent.change(screen.getByLabelText(/^Email for login/), { target: { value: email } });
  fireEvent.change(screen.getByLabelText(/^Initial password/), { target: { value: password } });
  if (opts.bio) fireEvent.change(screen.getByLabelText(/^Bio/), { target: { value: opts.bio } });
  for (const service of opts.services ?? []) fireEvent.click(screen.getByRole("checkbox", { name: service }));
  if (opts.active) fireEvent.click(screen.getByRole("checkbox", { name: "Specialist is active" }));
  fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);
  await screen.findByText("Specialist added.");
  cleanup();
}

beforeEach(async () => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-sp-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "sp.db");
  h.cookieJar.clear();
  await signedInAdmin();
});

afterEach(() => {
  closeDb();
  cleanup();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("T11 the specialists table", () => {
  it("lists the seeded specialists in name order with avatar, profile line, account email, service tags and status", async () => {
    const { container } = await renderAdmin();
    expect(container.querySelector("h1")?.textContent).toBe("Specialists");
    expect(container.textContent).toContain("Changes are visible to customers immediately");
    expect(screen.getByRole("button", { name: "New specialist" })).toBeTruthy();

    const list = rows(container);
    expect(list.length).toBe(3);
    expect(list.map((r) => r.querySelector(".sp-name")?.textContent)).toEqual([
      "Edgars Liepa",
      "Jānis Ozols",
      "Māris Kalniņš",
    ]);
    expect(Array.from(container.querySelectorAll(".sp-avatar")).map((a) => a.textContent)).toEqual(["EL", "JO", "MK"]);
    expect(list[0].textContent).toContain("Gentle with little ones");
    expect(list[0].textContent).toContain("edgars.liepa@frizieris.local");
    expect(tags(list[0])).toEqual(["Beard trim", "Haircut", "Kids haircut"]);
    expect(tags(list[1])).toEqual(["Beard trim", "Haircut", "Haircut + beard", "Styling / blow-dry"]);
    expect(container.querySelectorAll(".svc-badge-active").length).toBe(3);
    expect(container.querySelectorAll(".svc-kebab-btn").length).toBe(3);
  });

  it("shows None for a specialist without services and the Inactive badge for a deactivated one", async () => {
    const db = getDb();
    db.prepare("DELETE FROM ServiceSpecialist WHERE specialist_id = ?").run(EDGARS);
    db.prepare("UPDATE Specialist SET is_active = 0 WHERE id = ?").run(JANIS);
    const { container } = await renderAdmin();
    const list = rows(container);
    expect(list[0].querySelector(".sp-none")?.textContent).toBe("None");
    expect(list[1].querySelector(".svc-badge-inactive")?.textContent).toBe("Inactive");
    expect(list[2].querySelector(".svc-badge-active")?.textContent).toBe("Active");
  });

  it("refuses a signed-in customer the screen with the no-access redirect", async () => {
    await expect(
      createAccount(NONE, formData({
        fullName: "Anna Ozola",
        email: "anna@example.com",
        password: "anna1234",
        confirmPassword: "anna1234",
      })),
    ).rejects.toThrow();
    await expect(
      signIn(NONE, formData({ email: "anna@example.com", password: "anna1234" })),
    ).rejects.toThrow();
    const session = h.cookieJar.get(SESSION_COOKIE)!;
    const res = proxy(
      new NextRequest("http://localhost/admin/specialists", { headers: { cookie: `${SESSION_COOKIE}=${session}` } }),
    );
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/no-access");
  });
});

describe("T12 the New specialist dialog", () => {
  it("saves a specialist with the dialog's active flag, toasts, and the new row appears with its service tags", async () => {
    const { container } = await renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "New specialist" }));
    await screen.findByRole("heading", { level: 2, name: "New specialist" });

    // The mock's fields, placeholders and hints.
    expect((screen.getByLabelText(/^Full name/) as HTMLInputElement).placeholder).toBe("e.g. Rūta Bērze");
    expect((screen.getByLabelText(/^Email for login/) as HTMLInputElement).placeholder).toBe("name@example.com");
    expect((screen.getByLabelText(/^Initial password/) as HTMLInputElement).placeholder).toBe("Temporary password");
    expect((screen.getByLabelText(/^Bio/) as HTMLTextAreaElement).placeholder).toBe("A line about the specialist");
    expect(container.textContent).toContain("A customer account with this email is created together with the specialist.");
    expect(container.textContent).toContain("The specialist signs in with this and can change it later.");
    expect(container.textContent).toContain("Short profile text shown to customers.");
    expect((screen.getByRole("checkbox", { name: "Specialist is active" }) as HTMLInputElement).checked).toBe(false);
    for (const name of ["Haircut", "Beard trim", "Haircut + beard", "Colour", "Kids haircut", "Styling / blow-dry"]) {
      expect((screen.getByRole("checkbox", { name }) as HTMLInputElement).checked).toBe(false);
    }

    fireEvent.change(screen.getByLabelText(/^Full name/), { target: { value: "Rūta Bērze" } });
    fireEvent.change(screen.getByLabelText(/^Email for login/), { target: { value: "ruta@example.com" } });
    fireEvent.change(screen.getByLabelText(/^Initial password/), { target: { value: "ruta1234" } });
    fireEvent.change(screen.getByLabelText(/^Bio/), { target: { value: "Precise scissor work" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Haircut" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Beard trim" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Specialist is active" }));
    fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);
    await screen.findByText("Specialist added.");

    // The row and its linked account, on the same data.
    const db = getDb();
    expect((db.prepare("SELECT COUNT(*) AS n FROM Specialist").get() as { n: number }).n).toBe(4);
    const row = db.prepare("SELECT * FROM Specialist WHERE full_name = 'Rūta Bērze'").get() as {
      id: string; user_id: string; is_active: number; bio: string;
    };
    expect(row.is_active).toBe(1);
    expect(row.bio).toBe("Precise scissor work");
    const account = db.prepare("SELECT * FROM User WHERE id = ?").get(row.user_id) as {
      email: string; role: string; password_hash: string;
    };
    expect(account.email).toBe("ruta@example.com");
    expect(account.role).toBe("customer");
    expect(verifyPassword("ruta1234", account.password_hash)).toBe(true);
    const assoc = db.prepare("SELECT service_id FROM ServiceSpecialist WHERE specialist_id = ? ORDER BY service_id").all(row.id) as { service_id: string }[];
    expect(assoc.map((a) => a.service_id)).toEqual([HAIRCUT, BEARD]);

    cleanup();
    const again = await renderAdmin();
    const newRow = rows(again.container).find((r) => r.querySelector(".sp-name")?.textContent === "Rūta Bērze")!;
    expect(newRow.querySelector(".sp-avatar")?.textContent).toBe("RB");
    expect(tags(newRow)).toEqual(["Beard trim", "Haircut"]);
    expect(newRow.querySelector(".svc-badge-active")?.textContent).toBe("Active");
  });

  it("shows the field errors and the account refusals, saving nothing", async () => {
    await renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "New specialist" }));
    await screen.findByRole("heading", { level: 2, name: "New specialist" });
    const submit = () => fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);

    // Empty required fields.
    submit();
    expect(await screen.findByText("Name is required.")).toBeTruthy();
    expect(screen.getByText("Email is required.")).toBeTruthy();
    expect(screen.getByText("Password is required.")).toBeTruthy();

    // A login email another account already uses.
    fireEvent.change(screen.getByLabelText(/^Full name/), { target: { value: "Rūta Bērze" } });
    fireEvent.change(screen.getByLabelText(/^Email for login/), { target: { value: "janis.ozols@frizieris.local" } });
    fireEvent.change(screen.getByLabelText(/^Initial password/), { target: { value: "ruta1234" } });
    submit();
    expect(await screen.findByText("This email address is already registered.")).toBeTruthy();
    // The typed values stay in the fields across a refused save.
    expect((screen.getByLabelText(/^Full name/) as HTMLInputElement).value).toBe("R\u016Bta B\u0113rze");

    // A short password, through the account rules.
    fireEvent.change(screen.getByLabelText(/^Email for login/), { target: { value: "ruta@example.com" } });
    fireEvent.change(screen.getByLabelText(/^Initial password/), { target: { value: "short" } });
    submit();
    expect(await screen.findByText("Your password must be at least 8 characters.")).toBeTruthy();

    const { n } = getDb().prepare("SELECT COUNT(*) AS n FROM Specialist").get() as { n: number };
    expect(n).toBe(3);
  });
});

describe("T13 the Edit and Manage services dialogs", () => {
  it("prefills without a password field, saves new details, and the account signs in with the new email", async () => {
    await createViaDialog("Rūta Bērze", "ruta@example.com", {
      password: "ruta1234", bio: "Precise scissor work", services: ["Haircut"], active: true,
    });

    const { container } = await renderAdmin();
    fireEvent.click(kebab(container, "Rūta Bērze", "Edit"));
    await screen.findByRole("heading", { level: 2, name: "Edit specialist: Rūta Bērze" });
    expect((screen.getByLabelText(/^Full name/) as HTMLInputElement).value).toBe("Rūta Bērze");
    expect((screen.getByLabelText(/^Email for login/) as HTMLInputElement).value).toBe("ruta@example.com");
    expect((screen.getByLabelText(/^Bio/) as HTMLTextAreaElement).value).toBe("Precise scissor work");
    expect(screen.queryByLabelText(/^Initial password/)).toBeNull();
    // Services are managed through the dedicated dialog, not the edit form.
    expect(screen.queryByRole("checkbox", { name: "Haircut" })).toBeNull();
    expect((screen.getByRole("checkbox", { name: "Specialist is active" }) as HTMLInputElement).checked).toBe(true);

    fireEvent.change(screen.getByLabelText(/^Full name/), { target: { value: "Rūta B. Bērze" } });
    fireEvent.change(screen.getByLabelText(/^Email for login/), { target: { value: "ruta.b@example.com" } });
    fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);
    await screen.findByText("Specialist updated.");

    const db = getDb();
    expect((db.prepare("SELECT full_name FROM Specialist WHERE full_name LIKE 'Rūta B.%'").get() as { full_name: string }).full_name).toBe("Rūta B. Bērze");
    expect(db.prepare("SELECT 1 FROM User WHERE email = 'ruta.b@example.com'").get()).toBeTruthy();
    expect(db.prepare("SELECT 1 FROM User WHERE email = 'ruta@example.com'").get()).toBeUndefined();

    const old = await signIn(NONE, formData({ email: "ruta@example.com", password: "ruta1234" }));
    expect(old).toEqual({ error: "Incorrect email address or password." });
    await expect(
      signIn(NONE, formData({ email: "ruta.b@example.com", password: "ruta1234" })),
    ).rejects.toThrow();
  });

  it("saves the checked set in the Manage services dialog and updates the row's tags", async () => {
    const { container } = await renderAdmin();
    fireEvent.click(kebab(container, "Māris Kalniņš", "Manage services"));
    await screen.findByRole("heading", { level: 2, name: "Manage services · Māris Kalniņš" });
    expect(container.textContent).toContain("Uncheck a service to stop offering it. The change is visible to customers immediately.");
    const checked = () =>
      Array.from(container.querySelectorAll(".sp-checks input:checked")).map((c) => (c as HTMLInputElement).value);
    // DOM order follows the name-sorted service list.
    expect(checked()).toEqual([BEARD, COLOUR, HAIRCUT, STYLING]);

    fireEvent.click(screen.getByRole("checkbox", { name: "Beard trim" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Kids haircut" }));
    fireEvent.submit(screen.getByRole("button", { name: "Save" }).closest("form")!);
    await screen.findByText("Services updated.");

    const assoc = getDb()
      .prepare("SELECT service_id FROM ServiceSpecialist WHERE specialist_id = ? ORDER BY service_id")
      .all(MARIS) as { service_id: string }[];
    expect(assoc.map((a) => a.service_id)).toEqual([HAIRCUT, COLOUR, KIDS, STYLING]);

    cleanup();
    const again = await renderAdmin();
    const maris = rows(again.container).find((r) => r.querySelector(".sp-name")?.textContent === "Māris Kalniņš")!;
    expect(tags(maris)).toEqual(["Colour", "Haircut", "Kids haircut", "Styling / blow-dry"]);
  });
});

describe("T14 row menu, toggle and delete", () => {
  it("opens one row menu at a time and closes it on the outside", async () => {
    const { container } = await renderAdmin();
    const list = rows(container);
    fireEvent.click(list[0].querySelector(".svc-kebab-btn")!);
    expect(list[0].querySelectorAll(".svc-kebab-item").length).toBe(4);
    fireEvent.click(list[1].querySelector(".svc-kebab-btn")!);
    expect(list[0].querySelectorAll(".svc-kebab-item").length).toBe(0);
    expect(list[1].querySelectorAll(".svc-kebab-item").length).toBe(4);
    fireEvent.click(document.body);
    expect(container.querySelectorAll(".svc-kebab-item").length).toBe(0);
  });

  it("Deactivate and Activate flip the badge", async () => {
    const { container } = await renderAdmin();
    fireEvent.click(kebab(container, "Edgars Liepa", "Deactivate"));
    await screen.findByText("Specialist deactivated.");
    expect((getDb().prepare("SELECT is_active FROM Specialist WHERE id = ?").get(EDGARS) as { is_active: number }).is_active).toBe(0);

    cleanup();
    const again = await renderAdmin();
    const edgars = rows(again.container)[0];
    expect(edgars.querySelector(".svc-badge-inactive")?.textContent).toBe("Inactive");
    fireEvent.click(kebab(again.container, "Edgars Liepa", "Activate"));
    await screen.findByText("Specialist activated.");
    expect((getDb().prepare("SELECT is_active FROM Specialist WHERE id = ?").get(EDGARS) as { is_active: number }).is_active).toBe(1);
  });

  it("delete is two-step: refusals name the way out, a free specialist is removed, and Keep reverts", async () => {
    // A confirmed booking blocks the delete and points to Deactivate.
    const db = getDb();
    db.prepare("INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('cust1', 'cust1@test.local', 'h', 'One', 'customer')").run();
    const t = new Date(Date.now() + 7 * DAY).toISOString();
    db.prepare(
      "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('b1', 'cust1', ?, ?, ?, ?, 'confirmed')",
    ).run(KIDS, EDGARS, t, new Date(Date.parse(t) + 45 * 60_000).toISOString());

    const { container } = await renderAdmin();
    fireEvent.click(kebab(container, "Edgars Liepa", "Delete"));
    expect(container.textContent).toContain(`Delete \u201C${"Edgars Liepa"}\u201D?`);
    fireEvent.click(confirmButton(container, "Edgars Liepa", "Yes, delete"));
    await screen.findByText("This specialist has confirmed bookings and cannot be deleted. Deactivate instead.");
    expect(rows(container).length).toBe(3);

    // Remaining services block the delete and point to Manage services.
    fireEvent.click(kebab(container, "Jānis Ozols", "Delete"));
    fireEvent.click(confirmButton(container, "Jānis Ozols", "Yes, delete"));
    await screen.findByText("This specialist still offers services. Remove the service associations via Manage services before deleting.");
    expect(rows(container).length).toBe(3);

    // A free specialist is removed; the linked account stays and resolves.
    cleanup();
    await createViaDialog("Ieva Kalna", "ieva@example.com", {});
    const second = await renderAdmin();
    fireEvent.click(kebab(second.container, "Ieva Kalna", "Delete"));
    expect(second.container.textContent).toContain(`Delete \u201CIeva Kalna\u201D?`);
    // Keep reverts the confirm step.
    fireEvent.click(confirmButton(second.container, "Ieva Kalna", "Keep"));
    expect(second.container.querySelectorAll(".svc-table tbody tr").length).toBe(4);
    fireEvent.click(kebab(second.container, "Ieva Kalna", "Delete"));
    fireEvent.click(confirmButton(second.container, "Ieva Kalna", "Yes, delete"));
    await screen.findByText("Specialist deleted.");
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM Specialist").get() as { n: number }).n).toBe(3);
    expect(getDb().prepare("SELECT role FROM User WHERE email = 'ieva@example.com'").get()).toEqual({ role: "customer" });
  });

  it("the dialogs close on Cancel, the close button, the overlay and Escape without writing", async () => {
    const closeWays: Array<() => void> = [
      () => fireEvent.click(screen.getByRole("button", { name: "Cancel" })),
      () => fireEvent.click(screen.getByRole("button", { name: "Close" })),
      () => fireEvent.click(document.querySelector(".svc-modal-overlay")!),
    ];
    for (const close of closeWays) {
      await renderAdmin();
      fireEvent.click(screen.getByRole("button", { name: "New specialist" }));
      await screen.findByRole("heading", { level: 2, name: "New specialist" });
      fireEvent.change(screen.getByLabelText(/^Full name/), { target: { value: "Should Not Save" } });
      close();
      await new Promise((r) => setTimeout(r, 0));
      expect(screen.queryByRole("heading", { level: 2, name: "New specialist" })).toBeNull();
      cleanup();
    }

    await renderAdmin();
    fireEvent.click(screen.getByRole("button", { name: "New specialist" }));
    await screen.findByRole("heading", { level: 2, name: "New specialist" });
    fireEvent.keyDown(document, { key: "Escape" });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("heading", { level: 2, name: "New specialist" })).toBeNull();
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM Specialist").get() as { n: number }).n).toBe(3);
  });
});
