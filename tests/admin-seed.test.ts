// T8: on a fresh database, after all migrations run, a first administrator
// account exists with the credentials "kristaps" / "kristaps" (FR6).
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, closeDb } from "../lib/db";
import { verifyPassword } from "../lib/password";

let dir: string;

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-admin-seed-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "fresh.db");
});

afterEach(() => {
  closeDb();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("administrator seed", () => {
  it("creates a single administrator account whose password verifies as 'kristaps'", () => {
    const db = getDb();
    const rows = db
      .prepare("SELECT * FROM User WHERE role = 'administrator'")
      .all() as { id: string; email: string; password_hash: string; full_name: string }[];

    expect(rows.length).toBe(1);
    const [admin] = rows;
    expect(admin.email).toBe("kristaps@example.com");

    expect(verifyPassword("kristaps", admin.password_hash)).toBe(true);
    expect(verifyPassword("kristap", admin.password_hash)).toBe(false);
    // The stored value is a salted hash, never the plaintext password.
    expect(admin.password_hash).not.toContain("kristaps");
  });
});
