import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { applyPendingMigrations } from "./migrate";

function defaultDbPath(): string {
  return (
    process.env.FRIZIERIS_DB_PATH ??
    path.join(process.cwd(), "data", "frizieris.db")
  );
}

let db: DatabaseSync | null = null;

/**
 * The single place the application opens its SQLite database.
 * The database file, and its folder, are created on first use if missing.
 */
export function getDb(): DatabaseSync {
  if (db) return db;
  const file = defaultDbPath();
  mkdirSync(path.dirname(file), { recursive: true });
  const connection = new DatabaseSync(file);
  try {
    // WAL mode lets readers work while a write is in progress (DEMO-10); it
    // persists with the database file. foreign_keys is per-connection, so it
    // is set here, on the single place the database is opened.
    connection.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    // Pending migrations run on first open, before any query is served.
    applyPendingMigrations(connection);
  } catch (error) {
    // A connection that could not be brought up must not leak: close it and
    // rethrow so the next getDb() starts clean.
    connection.close();
    throw error;
  }
  db = connection;
  return connection;
}

/**
 * Proves the connection works by running a query.
 * Throws on any database error: a failed connection must surface, never fail silently.
 */
export function checkDatabase(): void {
  getDb().prepare("SELECT 1 AS ok").get();
}

/**
 * Closes the open database, if any. Used by tests to release the file.
 */
export function closeDb(): void {
  db?.close();
  db = null;
}
