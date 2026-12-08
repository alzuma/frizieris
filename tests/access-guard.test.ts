// @vitest-environment node
// T11-T13 and T15 (the enforcement layer): the proxy's access decision,
// proven against a temporary database the same way the seed test does.
// The proxy runs on the nodejs runtime and reads the session through the
// same lib/session read the layout uses, so a stale or forged session dies
// here, before any page renders.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";

// Sign-in and sign-up run for real in these tests, so the session cookie
// lands in a jar the tests can read and hand back to the proxy.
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

import { getDb, closeDb } from "../lib/db";
import { createAccount, signIn } from "../lib/auth";
import { SESSION_COOKIE } from "../lib/session";
import { proxy, PROTECTED_MATCHER, config } from "../proxy";

let dir: string;
const BASE = "http://localhost";

function formData(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

function requestFor(pathName: string, sessionValue?: string): NextRequest {
  const headers: Record<string, string> = {};
  if (sessionValue) headers.cookie = `${SESSION_COOKIE}=${sessionValue}`;
  return new NextRequest(`${BASE}${pathName}`, { headers });
}

function passesThrough(res: Response): void {
  expect(res.headers.get("x-middleware-next")).toBe("1");
}

function redirectTarget(res: Response): string {
  expect(res.status).toBe(307);
  const location = res.headers.get("location");
  expect(location).toBeTruthy();
  const url = new URL(location!);
  return url.pathname + url.search;
}

async function signedInIdOf(email: string, password: string): Promise<string> {
  await expect(
    signIn({ error: null }, formData({ email, password })),
  ).rejects.toThrow();
  const row = getDb()
    .prepare("SELECT id FROM User WHERE email = ?")
    .get(email) as { id: string };
  return row.id;
}

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-guard-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "guard.db");
  h.cookieJar.clear();
  h.redirects.length = 0;
});

afterEach(() => {
  closeDb();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("the access decision", () => {
  it("sends a signed-out person from every protected page to the sign-in page with the requested path, and leaves the public pages open", () => {
    for (const pathName of ["/services", "/book", "/bookings", "/admin", "/admin/bookings"]) {
      expect(redirectTarget(proxy(requestFor(pathName)))).toBe(
        `/login?next=${encodeURIComponent(pathName)}`,
      );
    }

    // The matcher is the whole protected list: the framework never calls
    // the proxy for anything else, so the home and the sign-in screens stay
    // open, and a refusal can never be refused.
    expect(PROTECTED_MATCHER).toEqual([
      "/services",
      "/book",
      "/bookings",
      "/admin",
      "/admin/:path*",
    ]);
    // The matcher Next parses is the same list, so the two cannot drift.
    expect(config.matcher).toEqual(PROTECTED_MATCHER);
  });

  it("refuses a signed-in customer the admin area with a redirect to the no-access page", async () => {
    await expect(
      createAccount({ error: null }, formData({
        fullName: "Anna Ozola",
        email: "anna@example.com",
        password: "anna1234",
        confirmPassword: "anna1234",
      })),
    ).rejects.toThrow();
    const anna = await signedInIdOf("anna@example.com", "anna1234");

    for (const pathName of ["/admin", "/admin/bookings"]) {
      expect(redirectTarget(proxy(requestFor(pathName, anna)))).toBe("/no-access");
    }
  });

  it("lets a signed-in administrator through to the admin area", async () => {
    const admin = await signedInIdOf("kristaps@example.com", "kristaps");

    for (const pathName of ["/admin", "/admin/bookings", "/book", "/bookings"]) {
      passesThrough(proxy(requestFor(pathName, admin)));
    }
  });

  it("lets a signed-in customer through to the customer pages, so a session survives navigation", async () => {
    await expect(
      createAccount({ error: null }, formData({
        fullName: "Anna Ozola",
        email: "anna@example.com",
        password: "anna1234",
        confirmPassword: "anna1234",
      })),
    ).rejects.toThrow();
    const anna = await signedInIdOf("anna@example.com", "anna1234");

    for (const pathName of ["/services", "/book", "/bookings"]) {
      passesThrough(proxy(requestFor(pathName, anna)));
    }
  });

  it("treats a forged or stale session as signed out", () => {
    expect(
      redirectTarget(
        proxy(requestFor("/bookings", "00000000-0000-4000-8000-000000000000")),
      ),
    ).toBe("/login?next=%2Fbookings");
  });
});
