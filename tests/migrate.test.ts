// T2: the migration runner creates a tracking table and applies pending
// migrations in order (FR2); a second run is a no-op, and a newly added
// migration applies on top without re-running the existing ones.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { applyPendingMigrations } from "../lib/migrate";

let dir: string;
let migrationsDir: string;
let db: DatabaseSync | null = null;

function freshConnection(): DatabaseSync {
  const file = path.join(dir, "test.db");
  db?.close();
  db = new DatabaseSync(file);
  return db;
}

function tableNames(connection: DatabaseSync): string[] {
  const rows = connection
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all() as { name: string }[];
  return rows.map((r) => r.name);
}

function appliedVersions(connection: DatabaseSync): string[] {
  const rows = connection
    .prepare("SELECT version FROM schema_migrations ORDER BY version")
    .all() as { version: string }[];
  return rows.map((r) => r.version);
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-migrate-"));
  migrationsDir = path.join(dir, "migrations");
  mkdirSync(migrationsDir);
});

afterEach(() => {
  db?.close();
  db = null;
  rmSync(dir, { recursive: true, force: true });
});

describe("migration runner", () => {
  it("creates the tracking table and applies pending migrations in order", () => {
    writeFileSync(
      path.join(migrationsDir, "001_first.sql"),
      "CREATE TABLE one (id TEXT PRIMARY KEY, note TEXT);",
    );
    writeFileSync(
      path.join(migrationsDir, "002_second.sql"),
      "CREATE TABLE two (id TEXT PRIMARY KEY);",
    );
    const connection = freshConnection();

    const applied = applyPendingMigrations(connection, migrationsDir);

    expect(applied).toBe(2);
    expect(tableNames(connection)).toEqual([
      "one",
      "schema_migrations",
      "two",
    ]);
    expect(appliedVersions(connection)).toEqual([
      "001_first.sql",
      "002_second.sql",
    ]);
  });

  it("is a no-op on a second run and leaves data unchanged", () => {
    writeFileSync(
      path.join(migrationsDir, "001_first.sql"),
      "CREATE TABLE one (id TEXT PRIMARY KEY, note TEXT);",
    );
    const connection = freshConnection();
    applyPendingMigrations(connection, migrationsDir);
    connection
      .prepare("INSERT INTO one (id, note) VALUES ('a', 'first')")
      .run();

    const applied = applyPendingMigrations(connection, migrationsDir);

    expect(applied).toBe(0);
    const rows = connection.prepare("SELECT * FROM one").all() as {
      id: string;
      note: string;
    }[];
    expect(rows).toEqual([{ id: "a", note: "first" }]);
  });

  it("applies only a new migration on top of the existing ones", () => {
    writeFileSync(
      path.join(migrationsDir, "001_first.sql"),
      "CREATE TABLE one (id TEXT PRIMARY KEY, note TEXT);",
    );
    const connection = freshConnection();
    applyPendingMigrations(connection, migrationsDir);
    connection
      .prepare("INSERT INTO one (id, note) VALUES ('a', 'first')")
      .run();

    writeFileSync(
      path.join(migrationsDir, "002_second.sql"),
      "CREATE TABLE two (id TEXT PRIMARY KEY);",
    );
    const applied = applyPendingMigrations(connection, migrationsDir);

    expect(applied).toBe(1);
    const { n } = connection
      .prepare("SELECT COUNT(*) AS n FROM one")
      .get() as { n: number };
    expect(n).toBe(1);
    const { note } = connection
      .prepare("SELECT note FROM one WHERE id = 'a'")
      .get() as { note: string };
    expect(note).toBe("first");
    expect(tableNames(connection)).toContain("two");
    expect(appliedVersions(connection)).toEqual([
      "001_first.sql",
      "002_second.sql",
    ]);
  });

  it("rolls back a migration that fails and records nothing for it", () => {
    writeFileSync(
      path.join(migrationsDir, "001_first.sql"),
      [
        "CREATE TABLE one (id TEXT PRIMARY KEY);",
        "INSERT INTO one (id) VALUES ('ok');",
        "INSERT INTO nonexistent_table (id) VALUES (1);",
      ].join("\n"),
    );
    const connection = freshConnection();

    expect(() => applyPendingMigrations(connection, migrationsDir)).toThrow();

    expect(tableNames(connection)).toEqual(["schema_migrations"]);
    const { n } = connection
      .prepare("SELECT COUNT(*) AS n FROM schema_migrations")
      .get() as { n: number };
    expect(n).toBe(0);
  });
});
