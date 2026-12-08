// @vitest-environment node
// T1-T8 (DEMO-5): the four service-management server actions, proven against
// a temporary database with a real session cookie and a stubbed
// revalidatePath, the same way the booking actions are tested. The seeded
// administrator (migration 003) and catalog (migration 004) are the data
// under test.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, closeDb } from "../lib/db";
import {
  createService,
  updateService,
  toggleService,
  deleteService,
  type ServiceState,
} from "../lib/services";
import { SESSION_COOKIE } from "../lib/session";

vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => {
        const value = jar.get(name);
        return value === undefined ? undefined : { name, value };
      },
      set: (name: string, value: string) => {
        jar.set(name, value);
      },
      delete: (name: string) => {
        jar.delete(name);
      },
      has: (name: string) => jar.has(name),
    }),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const jar = new Map<string, string>();
const NONE: ServiceState = { ok: false, error: null };

// Seeded ids (migrations 003 and 004).
const ADMIN = "c1f8a2b0-6f4d-4e3a-9b2c-7d5e8f0a1b3c"; // the seeded administrator
const HAIRCUT = "9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01"; // offered by three specialists
const KIDS = "9a1b2c3d-0005-4a6b-8c7d-0a1b2c3d4e05"; // offered by one, no bookings
const STYLING = "9a1b2c3d-0006-4a6b-8c7d-0a1b2c3d4e06"; // offered by two, no bookings
const JANIS = "5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11";

let dir: string;
const DAY = 86_400_000;

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

function serviceCount(): number {
  return (getDb().prepare("SELECT COUNT(*) AS n FROM Service").get() as { n: number }).n;
}

// Every row of the catalog, in one comparable string.
function catalogSnapshot(): string {
  return JSON.stringify(
    getDb()
      .prepare("SELECT id, name, description, duration_minutes, price_cents, is_active FROM Service ORDER BY id")
      .all(),
  );
}

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-service-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "fresh.db");
  jar.clear();
  getDb().prepare(
    "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('cust1', 'cust1@test.local', 'h', 'One', 'customer')",
  ).run();
});

afterEach(() => {
  closeDb();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("createService", () => {
  it("stores a new service with the entered values, a fresh UUID-style id, the price in whole cents, and the service inactive", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await createService(NONE, form({
      name: "Fade",
      description: "Tapered fade, low skin.",
      price: "25",
      duration: "45",
    }));
    expect(state).toEqual({ ok: true, error: null });
    expect(serviceCount()).toBe(7);

    const row = getDb().prepare("SELECT * FROM Service WHERE name = 'Fade'").get() as Record<string, unknown>;
    expect(row.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(row.description).toBe("Tapered fade, low skin.");
    expect(row.price_cents).toBe(2500);
    expect(row.duration_minutes).toBe(45);
    expect(row.is_active).toBe(0);
  });

  it("stores it active when the checkbox is on", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await createService(NONE, form({
      name: "Fade", description: "", price: "12.50", duration: "30", active: "on",
    }));
    expect(state.ok).toBe(true);
    const row = getDb().prepare("SELECT * FROM Service WHERE name = 'Fade'").get() as Record<string, unknown>;
    expect(row.is_active).toBe(1);
    expect(row.price_cents).toBe(1250);
  });

  it("rounds extra precision to the nearest cent and the nearest whole minute", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await createService(NONE, form({
      name: "Fade", description: "", price: "10.999", duration: "45.5",
    }));
    expect(state.ok).toBe(true);
    const row = getDb().prepare("SELECT * FROM Service WHERE name = 'Fade'").get() as Record<string, unknown>;
    expect(row.price_cents).toBe(1100);
    expect(row.duration_minutes).toBe(46);
  });
});

describe("updateService", () => {
  it("replaces only the named service's values, every other row untouched", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = getDb().prepare("SELECT * FROM Service WHERE id != ? ORDER BY id").all(HAIRCUT);

    const state = await updateService(NONE, form({
      serviceId: HAIRCUT,
      name: "Haircut, senior",
      description: "A longer classic cut.",
      price: "20.50",
      duration: "60",
      active: "on",
    }));
    expect(state).toEqual({ ok: true, error: null });

    const row = getDb().prepare("SELECT * FROM Service WHERE id = ?").get(HAIRCUT) as Record<string, unknown>;
    expect(row.name).toBe("Haircut, senior");
    expect(row.description).toBe("A longer classic cut.");
    expect(row.price_cents).toBe(2050);
    expect(row.duration_minutes).toBe(60);
    expect(row.is_active).toBe(1);
    expect(getDb().prepare("SELECT * FROM Service WHERE id != ? ORDER BY id").all(HAIRCUT)).toEqual(before);
  });

  it("refuses an unknown service and changes nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await updateService(NONE, form({
      serviceId: "no-such-service", name: "Fade", description: "", price: "25", duration: "45",
    }));
    expect(state.ok).toBe(false);
    expect(state.error).toBeTruthy();
    expect(serviceCount()).toBe(6);
  });
});

describe("toggleService", () => {
  it("flips only the active flag of the named service", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = getDb()
      .prepare("SELECT name, description, duration_minutes, price_cents FROM Service WHERE id = ?")
      .get(HAIRCUT) as Record<string, unknown>;

    expect((await toggleService(NONE, form({ serviceId: HAIRCUT }))).ok).toBe(true);
    expect((getDb().prepare("SELECT is_active FROM Service WHERE id = ?").get(HAIRCUT) as { is_active: number }).is_active).toBe(0);
    expect(getDb().prepare("SELECT name, description, duration_minutes, price_cents FROM Service WHERE id = ?").get(HAIRCUT)).toEqual(before);

    expect((await toggleService(NONE, form({ serviceId: HAIRCUT }))).ok).toBe(true);
    expect((getDb().prepare("SELECT is_active FROM Service WHERE id = ?").get(HAIRCUT) as { is_active: number }).is_active).toBe(1);
  });

  it("refuses an unknown service", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await toggleService(NONE, form({ serviceId: "no-such-service" }));
    expect(state.ok).toBe(false);
    expect(state.error).toBeTruthy();
  });
});

describe("deleteService", () => {
  it("deletes a service that nothing references and nothing else changes", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const db = getDb();
    db.prepare("DELETE FROM ServiceSpecialist WHERE service_id = ?").run(STYLING);
    const before = db.prepare("SELECT * FROM Service WHERE id != ? ORDER BY id").all(STYLING);

    const state = await deleteService(NONE, form({ serviceId: STYLING }));
    expect(state).toEqual({ ok: true, error: null });
    expect(serviceCount()).toBe(5);
    expect(db.prepare("SELECT 1 FROM Service WHERE id = ?").get(STYLING)).toBeUndefined();
    expect(db.prepare("SELECT * FROM Service WHERE id != ? ORDER BY id").all(STYLING)).toEqual(before);
  });

  it("keeps a service that has a customer booking, pointing to Deactivate", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const db = getDb();
    const t = new Date(Date.now() + 7 * DAY).toISOString();
    db.prepare(
      "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('b1', 'cust1', ?, ?, ?, ?, 'confirmed')",
    ).run(HAIRCUT, JANIS, t, new Date(Date.parse(t) + 45 * 60_000).toISOString());

    const state = await deleteService(NONE, form({ serviceId: HAIRCUT }));
    expect(state.ok).toBe(false);
    expect(state.error).toMatch(/still used by bookings or specialist associations/i);
    expect(state.error).toMatch(/Deactivate/);
    expect(db.prepare("SELECT 1 FROM Service WHERE id = ?").get(HAIRCUT)).toBeTruthy();
    expect(serviceCount()).toBe(6);
  });

  it("keeps a service that specialists still offer", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await deleteService(NONE, form({ serviceId: KIDS }));
    expect(state.ok).toBe(false);
    expect(state.error).toMatch(/Deactivate/);
    expect(getDb().prepare("SELECT 1 FROM Service WHERE id = ?").get(KIDS)).toBeTruthy();
  });

  it("refuses an unknown service", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await deleteService(NONE, form({ serviceId: "no-such-service" }));
    expect(state.ok).toBe(false);
    expect(state.error).toBeTruthy();
  });
});

describe("the administrator role check", () => {
  it("rejects every operation for a signed-out caller and a customer, changing nothing", async () => {
    const db = getDb();
    db.prepare("DELETE FROM ServiceSpecialist WHERE service_id = ?").run(STYLING); // free to delete
    for (const session of [undefined, "cust1"]) {
      jar.clear();
      if (session) jar.set(SESSION_COOKIE, session);
      const snapshot = catalogSnapshot();

      const created = await createService(NONE, form({ name: "Fade", description: "", price: "25", duration: "45" }));
      const updated = await updateService(NONE, form({ serviceId: HAIRCUT, name: "No", description: "", price: "25", duration: "45" }));
      const toggled = await toggleService(NONE, form({ serviceId: HAIRCUT }));
      const deleted = await deleteService(NONE, form({ serviceId: STYLING }));

      for (const state of [created, updated, toggled, deleted]) {
        expect(state.ok).toBe(false);
        expect(state.error).toBe("Only an administrator can manage services.");
      }
      expect(catalogSnapshot()).toBe(snapshot);
    }
  });
});

describe("field validation", () => {
  const INVALID_NAMES = ["", "   "];
  const INVALID_PRICES = ["", "0", "-5", "0.004"];
  const INVALID_DURATIONS = ["", "0", "-10", "0.4"];

  it("create refuses an empty name, a missing, zero, negative or sub-cent price and a missing, zero, negative or sub-minute duration, writing nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const base = { name: "Fade", description: "", price: "25", duration: "45" };

    for (const name of INVALID_NAMES) {
      const state = await createService(NONE, form({ ...base, name }));
      expect(state.ok).toBe(false);
      expect(state.error).toBe("Name is required.");
    }
    for (const price of INVALID_PRICES) {
      const state = await createService(NONE, form({ ...base, price }));
      expect(state.ok).toBe(false);
      expect(state.error).toBe("Enter a price greater than 0.");
    }
    for (const duration of INVALID_DURATIONS) {
      const state = await createService(NONE, form({ ...base, duration }));
      expect(state.ok).toBe(false);
      expect(state.error).toBe("Enter a duration greater than 0.");
    }
    expect(serviceCount()).toBe(6);
  });

  it("update refuses the same invalid values, changing nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const snapshot = catalogSnapshot();
    const base = { serviceId: HAIRCUT, name: "Haircut", description: "", price: "25", duration: "45" };

    for (const [field, values] of [
      ["name", INVALID_NAMES],
      ["price", INVALID_PRICES],
      ["duration", INVALID_DURATIONS],
    ] as const) {
      for (const value of values) {
        const state = await updateService(NONE, form({ ...base, [field]: value }));
        expect(state.ok).toBe(false);
        expect(state.error).toBeTruthy();
      }
    }
    expect(catalogSnapshot()).toBe(snapshot);
  });
});
