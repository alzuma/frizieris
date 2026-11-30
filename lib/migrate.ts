// Numbered, replayable schema migrations for the SQLite database (DEMO-10).
// Migrations are .sql files in the migrations directory named NNN_description.sql.
// Applied versions are recorded in the schema_migrations table, so a run only
// applies what is new, in ascending filename order, each in its own transaction.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

const MIGRATION_FILE = /^\d{3}_.+\.sql$/;

function defaultMigrationsDir(): string {
  return path.join(process.cwd(), "migrations");
}

/**
 * Applies every migration file not yet recorded in schema_migrations.
 * Returns how many migrations were applied. A migration that fails rolls
 * back its own transaction and is not recorded, so the next run retries it.
 */
export function applyPendingMigrations(
  db: DatabaseSync,
  dir: string = defaultMigrationsDir(),
): number {
  db.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (\n" +
      "  version TEXT PRIMARY KEY,\n" +
      "  applied_at TEXT NOT NULL\n" +
      ")",
  );
  const files = readdirSync(dir)
    .filter((name) => MIGRATION_FILE.test(name))
    .sort();
  const applied = new Set(
    (
      db
        .prepare("SELECT version FROM schema_migrations")
        .all() as { version: string }[]
    ).map((row) => row.version),
  );

  let count = 0;
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = readFileSync(path.join(dir, file), "utf8");
    db.exec("BEGIN");
    try {
      db.exec(sql);
      db.prepare(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)",
      ).run(file, new Date().toISOString());
      db.exec("COMMIT");
      count += 1;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  return count;
}
