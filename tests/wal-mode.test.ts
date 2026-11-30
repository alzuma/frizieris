// T3: after the application opens the database, the journal mode is WAL and
// a concurrent read succeeds while a write transaction is open (FR3).
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, closeDb } from "../lib/db";

let dir: string;
let file: string;

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-wal-"));
  file = path.join(dir, "fresh.db");
  process.env.FRIZIERIS_DB_PATH = file;
});

afterEach(() => {
  closeDb();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("WAL journal mode", () => {
  it("is enabled when the application opens the database", () => {
    const { journal_mode } = getDb()
      .prepare("PRAGMA journal_mode")
      .get() as { journal_mode: string };
    expect(journal_mode).toBe("wal");
  });

  it("lets a reader work while a write transaction is in progress", () => {
    const reader = getDb();
    const writer = new DatabaseSync(file);
    try {
      writer.exec("BEGIN IMMEDIATE");
      writer
        .prepare(
          "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('u1', 'a@example.com', 'h', 'A', 'customer')",
        )
        .run();

      // The reader sees the pre-transaction state and does not block.
      const { n } = reader
        .prepare("SELECT COUNT(*) AS n FROM User WHERE email = 'a@example.com'")
        .get() as { n: number };
      expect(n).toBe(0);

      writer.exec("COMMIT");

      const { n: after } = reader
        .prepare("SELECT COUNT(*) AS n FROM User WHERE email = 'a@example.com'")
        .get() as { n: number };
      expect(after).toBe(1);
    } finally {
      writer.close();
    }
  });
});
