// @vitest-environment jsdom
// T16 and the base: the layout reads the session once and hands the
// signed-in person to the navigation: a signed-out visitor sees only the
// customer area, a signed-in customer keeps it, and a signed-in
// administrator is the only one offered the admin area.
import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  afterEach,
  vi,
} from "vitest";
import { render, screen, within } from "@testing-library/react";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement } from "react";

const h = vi.hoisted(() => ({
  cookieJar: new Map<string, string>(),
  redirects: [] as string[],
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
    h.redirects.push(url);
    throw new Error(`REDIRECT:${url}`);
  },
  usePathname: () => "/",
}));

import { closeDb } from "../lib/db";
import { createAccount, signIn } from "../lib/auth";
import RootLayout from "../app/layout";
import HomePage from "../app/page";

let dir: string;

const CUSTOMER_NAV_LABELS = ["Home", "Services", "Book an appointment", "My bookings"];
const ADMIN_NAV_LABELS = ["Dashboard", "Specialists", "Working hours", "Bookings"];

function formData(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

async function renderLayout() {
  render(
    await RootLayout({
      children: createElement(HomePage),
      params: Promise.resolve({}),
    }),
  );
}

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-layout-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "layout.db");
});

beforeEach(() => {
  closeDb();
  h.cookieJar.clear();
});

afterEach(() => {
  closeDb();
});

afterAll(() => {
  closeDb();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("the root layout with the session", () => {
  it("a signed-out visitor sees the home page and only the customer navigation area", async () => {
    await renderLayout();

    expect(screen.getByRole("heading", { level: 1, name: "Welcome to Frizieris" }))
      .toBeTruthy();
    expect(screen.getByText("Database connected")).toBeTruthy();
    const customerNav = screen.getByRole("navigation", { name: "Customer area" });
    for (const label of CUSTOMER_NAV_LABELS) {
      expect(within(customerNav).getByText(label)).toBeTruthy();
    }
    // The admin area is offered only to a signed-in administrator.
    expect(screen.queryByRole("navigation", { name: "Admin area" })).toBeNull();
    for (const label of ADMIN_NAV_LABELS) {
      expect(within(customerNav).queryByText(label)).toBeNull();
    }
    expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  });

  it("a signed-in customer sees the customer area with their session line, and no admin area", async () => {
    await expect(
      createAccount({ error: null }, formData({
        fullName: "Anna Ozola",
        email: "anna@example.com",
        password: "anna1234",
        confirmPassword: "anna1234",
      })),
    ).rejects.toThrow();
    await expect(
      signIn({ error: null }, formData({
        email: "anna@example.com",
        password: "anna1234",
      })),
    ).rejects.toThrow();

    await renderLayout();

    expect(screen.getByRole("navigation", { name: "Customer area" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Admin area" })).toBeNull();
    expect(screen.getByText("Anna Ozola · customer")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });

  it("a signed-in administrator sees both areas with their session line", async () => {
    // The seeded administrator signs in against the temporary database.
    await expect(
      signIn({ error: null }, formData({
        email: "kristaps@example.com",
        password: "kristaps",
      })),
    ).rejects.toThrow();

    await renderLayout();

    expect(screen.getByRole("navigation", { name: "Customer area" })).toBeTruthy();
    const adminNav = screen.getByRole("navigation", { name: "Admin area" });
    for (const label of ADMIN_NAV_LABELS) {
      expect(within(adminNav).getByText(label)).toBeTruthy();
    }
    expect(screen.getByText("Kristaps · administrator")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });
});
