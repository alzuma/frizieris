// T1-T5, T8, T9 (core layer): the account operations and the session,
// proven against a temporary database the same way the seed test does.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// The session is a cookie the tests control directly, and the redirects the
// actions perform are recorded instead of thrown away.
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
import { verifyPassword } from "../lib/password";
import {
  createAccount,
  signIn,
  signOut,
  type SignInState,
  type SignUpState,
} from "../lib/auth";
import { getSessionUser, SESSION_COOKIE } from "../lib/session";

let dir: string;

function formData(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const ok: SignInState = { error: null };
const okUp: SignUpState = { error: null };

function userCount(): number {
  const row = getDb().prepare("SELECT COUNT(*) AS n FROM User").get() as { n: number };
  return row.n;
}

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-auth-core-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "auth.db");
  h.cookieJar.clear();
  h.redirects.length = 0;
});

afterEach(() => {
  closeDb();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("account and session core", () => {
  it("signing up creates a customer account whose stored password verifies and hides the original", async () => {
    await expect(
      createAccount(okUp, formData({
        fullName: "Anna Ozola",
        email: "anna@example.com",
        password: "anna1234",
        confirmPassword: "anna1234",
      })),
    ).rejects.toThrow("REDIRECT:/login?created=1");

    const row = getDb()
      .prepare("SELECT * FROM User WHERE email = 'anna@example.com'")
      .get() as { id: string; full_name: string; role: string; password_hash: string };

    expect(row.role).toBe("customer");
    expect(row.full_name).toBe("Anna Ozola");
    expect(verifyPassword("anna1234", row.password_hash)).toBe(true);
    expect(verifyPassword("anna1235", row.password_hash)).toBe(false);
    // The stored value is a salted scrypt hash, never the plaintext password.
    expect(row.password_hash).toMatch(/^scrypt\$[0-9a-f]+\$/);
    expect(row.password_hash).not.toContain("anna1234");
  });

  it("refuses a taken email, an invalid email, a short password and a mismatched confirmation without creating an account", async () => {
    await expect(
      createAccount(okUp, formData({
        fullName: "Anna Ozola",
        email: "anna@example.com",
        password: "anna1234",
        confirmPassword: "anna1234",
      })),
    ).rejects.toThrow();

    const before = userCount();

    expect(
      await createAccount(okUp, formData({
        fullName: "Someone Else",
        email: "anna@example.com",
        password: "different1",
        confirmPassword: "different1",
      })),
    ).toEqual({ error: "This email address is already registered." });

    expect(
      await createAccount(okUp, formData({
        fullName: "Marsa Kalna",
        email: "not-an-email",
        password: "longenough1",
        confirmPassword: "longenough1",
      })),
    ).toEqual({ error: "Enter a valid email address." });

    expect(
      await createAccount(okUp, formData({
        fullName: "Marsa Kalna",
        email: "marsa@example.com",
        password: "short",
        confirmPassword: "short",
      })),
    ).toEqual({ error: "Your password must be at least 8 characters." });

    expect(
      await createAccount(okUp, formData({
        fullName: "Kaspars Berts",
        email: "kaspars@example.com",
        password: "longenough1",
        confirmPassword: "longenough2",
      })),
    ).toEqual({ error: "Passwords do not match." });

    expect(userCount()).toBe(before);
  });

  it("signing in on a fresh database with the seeded administrator starts a session for that account", async () => {
    await expect(
      signIn(ok, formData({
        email: "kristaps@example.com",
        password: "kristaps",
      })),
    ).rejects.toThrow("REDIRECT:/");

    const admin = getDb()
      .prepare("SELECT id FROM User WHERE role = 'administrator'")
      .get() as { id: string };
    expect(h.cookieJar.get(SESSION_COOKIE)).toBe(admin.id);
  });

  it("signing in with an unknown email and with a wrong password answers one generic refusal and starts no session", async () => {
    expect(
      await signIn(ok, formData({
        email: "nobody@example.com",
        password: "whatever1",
      })),
    ).toEqual({ error: "Incorrect email address or password." });

    expect(
      await signIn(ok, formData({
        email: "kristaps@example.com",
        password: "wrong-password",
      })),
    ).toEqual({ error: "Incorrect email address or password." });

    expect(h.cookieJar.has(SESSION_COOKIE)).toBe(false);
  });

  it("the session read returns the signed-in person, returns nothing for a missing or stale session, and sign out ends it", async () => {
    await expect(
      createAccount(okUp, formData({
        fullName: "Anna Ozola",
        email: "anna@example.com",
        password: "anna1234",
        confirmPassword: "anna1234",
      })),
    ).rejects.toThrow();
    await expect(
      signIn(ok, formData({
        email: "anna@example.com",
        password: "anna1234",
      })),
    ).rejects.toThrow();

    const anna = getDb()
      .prepare("SELECT id FROM User WHERE email = 'anna@example.com'")
      .get() as { id: string };
    expect(await getSessionUser()).toEqual({
      id: anna.id,
      email: "anna@example.com",
      fullName: "Anna Ozola",
      role: "customer",
    });

    // A session pointing at a user that no longer exists is stale: nothing.
    h.cookieJar.set(SESSION_COOKIE, "00000000-0000-4000-8000-000000000000");
    expect(await getSessionUser()).toBeNull();

    h.cookieJar.delete(SESSION_COOKIE);
    expect(await getSessionUser()).toBeNull();

    h.cookieJar.set(SESSION_COOKIE, anna.id);
    await expect(signOut()).rejects.toThrow("REDIRECT:/login");
    expect(h.cookieJar.has(SESSION_COOKIE)).toBe(false);
    expect(await getSessionUser()).toBeNull();
  });

  it("a successful sign-in sends the person to the requested path, and an unsafe path back to the home page", async () => {
    const form = (requestedPath: string) =>
      formData({
        email: "kristaps@example.com",
        password: "kristaps",
        requestedPath,
      });

    await expect(signIn(ok, form("/bookings"))).rejects.toThrow("REDIRECT:/bookings");
    for (const unsafe of [
      "//evil.example",
      "https://evil.example",
      "/\\evil.example",
      "not-a-path",
      "",
    ]) {
      await expect(signIn(ok, form(unsafe))).rejects.toThrow("REDIRECT:/");
    }
  });
});
