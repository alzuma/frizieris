// @vitest-environment node
// T1-T6 (DEMO-6): the five specialist-management server actions, proven
// against a temporary database with a real session cookie and a stubbed
// revalidatePath, the same way the service actions are tested. The seeded
// administrator (migration 003) and catalog (migration 004) are the data
// under test.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, closeDb } from "../lib/db";
import { revalidatePath } from "next/cache";
import {
  createSpecialist,
  updateSpecialist,
  manageSpecialistServices,
  toggleSpecialist,
  deleteSpecialist,
  manageServiceSpecialists,
  type SpecialistState,
} from "../lib/specialists";
import { SESSION_COOKIE, sessionUserFromId } from "../lib/session";
import { verifyPassword } from "../lib/password";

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
const NONE: SpecialistState = { ok: false, error: null };

// Seeded ids (migrations 003 and 004).
const ADMIN = "c1f8a2b0-6f4d-4e3a-9b2c-7d5e8f0a1b3c"; // the seeded administrator
const HAIRCUT = "9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01";
const KIDS = "9a1b2c3d-0005-4a6b-8c7d-0a1b2c3d4e05";
const COLOUR = "9a1b2c3d-0004-4a6b-8c7d-0a1b2c3d4e04";
const STYLING = "9a1b2c3d-0006-4a6b-8c7d-0a1b2c3d4e06";
const JANIS = "5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11"; // haircut, beard, combo, styling
const MARIS = "5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22"; // haircut, beard, colour, styling
const EDGARS = "5e6f7a8b-0133-4c6d-8a7e-2c3d4e5f6a33"; // haircut, kids, beard
const EDGARS_USER = "7c8d9e0f-0033-4b5c-9a6d-1b2c3d4e5f33";

let dir: string;
const DAY = 86_400_000;

function form(fields: Record<string, string | string[]>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    if (Array.isArray(value)) {
      for (const item of value) data.append(name, item);
    } else {
      data.set(name, value);
    }
  }
  return data;
}

function specialistCount(): number {
  return (getDb().prepare("SELECT COUNT(*) AS n FROM Specialist").get() as { n: number }).n;
}

// Every row of the data these actions manage, in one comparable string.
function snapshot(): string {
  const db = getDb();
  return JSON.stringify({
    specialists: db.prepare("SELECT * FROM Specialist ORDER BY id").all(),
    associations: db.prepare("SELECT * FROM ServiceSpecialist ORDER BY service_id, specialist_id").all(),
    users: db.prepare("SELECT id, email, password_hash, full_name, role FROM User ORDER BY id").all(),
  });
}

function setEdgarsFree(): void {
  const db = getDb();
  db.prepare("DELETE FROM ServiceSpecialist WHERE specialist_id = ?").run(EDGARS);
  db.prepare("DELETE FROM Booking WHERE specialist_id = ?").run(EDGARS);
}

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-specialist-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "fresh.db");
  jar.clear();
  vi.clearAllMocks();
  getDb().prepare(
    "INSERT INTO User (id, email, password_hash, full_name, role) VALUES ('cust1', 'cust1@test.local', 'h', 'One', 'customer')",
  ).run();
});

afterEach(() => {
  closeDb();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

describe("createSpecialist", () => {
  it("creates the specialist, its linked customer account and one association per checked service, inactive by default", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await createSpecialist(NONE, form({
      fullName: "Rūta Bērze",
      email: "ruta@example.com",
      password: "ruta1234",
      bio: "Precise scissor work",
      serviceIds: [HAIRCUT, KIDS],
    }));
    expect(state).toEqual({ ok: true, error: null });
    expect(specialistCount()).toBe(4);

    const row = getDb()
      .prepare("SELECT * FROM Specialist WHERE full_name = 'Rūta Bērze'")
      .get() as { id: string; user_id: string; bio: string; is_active: number };
    expect(row.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(row.bio).toBe("Precise scissor work");
    expect(row.is_active).toBe(0);

    // The linked account is a customer whose stored hash verifies the password.
    const account = getDb()
      .prepare("SELECT * FROM User WHERE id = ?")
      .get(row.user_id) as { email: string; full_name: string; role: string; password_hash: string };
    expect(account.email).toBe("ruta@example.com");
    expect(account.full_name).toBe("Rūta Bērze");
    expect(account.role).toBe("customer");
    expect(verifyPassword("ruta1234", account.password_hash)).toBe(true);

    const associations = getDb()
      .prepare("SELECT service_id FROM ServiceSpecialist WHERE specialist_id = ? ORDER BY service_id")
      .all(row.id) as { service_id: string }[];
    expect(associations.map((a) => a.service_id)).toEqual([HAIRCUT, KIDS]);

    // The revalidation list covers all three admin screens and the customer screens.
    const paths = vi.mocked(revalidatePath).mock.calls.map(([p]) => p);
    expect(paths.sort()).toEqual(["/admin/bookings", "/admin/services", "/admin/specialists", "/admin/working-hours", "/book", "/bookings", "/services"]);
  });

  it("stores it active when the checkbox is on", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await createSpecialist(NONE, form({
      fullName: "Rūta Bērze", email: "ruta@example.com", password: "ruta1234",
      bio: "", serviceIds: [], active: "on",
    }));
    expect(state.ok).toBe(true);
    const row = getDb().prepare("SELECT * FROM Specialist WHERE full_name = 'Rūta Bērze'").get() as { is_active: number };
    expect(row.is_active).toBe(1);
  });

  it("refuses a login email already used by an account, naming the conflict, and creates nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    for (const email of ["janis.ozols@frizieris.local", "kristaps@example.com"]) {
      const state = await createSpecialist(NONE, form({
        fullName: "Rūta Bērze", email, password: "ruta1234", bio: "", serviceIds: [HAIRCUT],
      }));
      expect(state).toEqual({ ok: false, error: "This email address is already registered." });
    }
    expect(snapshot()).toBe(before);
    expect(specialistCount()).toBe(3);
  });

  it("refuses a password shorter than eight characters with the account rules' error, creating nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    for (const password of ["", "short1"]) {
      const state = await createSpecialist(NONE, form({
        fullName: "Rūta Bērze", email: "ruta@example.com", password, bio: "", serviceIds: [],
      }));
      expect(state).toEqual({ ok: false, error: "Your password must be at least 8 characters." });
    }
    expect(snapshot()).toBe(before);
    expect(specialistCount()).toBe(3);
    expect(getDb().prepare("SELECT 1 FROM User WHERE email = 'ruta@example.com'").get()).toBeUndefined();
  });
});

describe("updateSpecialist", () => {
  it("replaces only the named specialist's details and the linked account's login email", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const db = getDb();
    const beforeOthers = db.prepare("SELECT * FROM Specialist WHERE id != ? ORDER BY id").all(JANIS);
    const oldHash = (db.prepare("SELECT password_hash FROM User WHERE email = 'janis.ozols@frizieris.local'").get() as { password_hash: string }).password_hash;

    const state = await updateSpecialist(NONE, form({
      specialistId: JANIS,
      fullName: "Jānis Ozols, senior",
      email: "janis.senior@example.com",
      bio: "A longer line.",
      active: "on",
    }));
    expect(state).toEqual({ ok: true, error: null });

    const row = db.prepare("SELECT * FROM Specialist WHERE id = ?").get(JANIS) as { user_id: string; full_name: string; bio: string; is_active: number };
    expect(row.full_name).toBe("Jānis Ozols, senior");
    expect(row.bio).toBe("A longer line.");
    expect(row.is_active).toBe(1);
    expect(db.prepare("SELECT * FROM Specialist WHERE id != ? ORDER BY id").all(JANIS)).toEqual(beforeOthers);

    // The account follows the email: the new address resolves, the old one no
    // longer does, and the stored hash is the one the account had before.
    expect(db.prepare("SELECT 1 FROM User WHERE email = 'janis.ozols@frizieris.local'").get()).toBeUndefined();
    const account = db.prepare("SELECT * FROM User WHERE email = 'janis.senior@example.com'").get() as { id: string; password_hash: string };
    expect(account.id).toBe(row.user_id);
    expect(account.password_hash).toBe(oldHash);
  });

  it("refuses a login email used by a different account, changing nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    const state = await updateSpecialist(NONE, form({
      specialistId: MARIS,
      fullName: "Māris Kalniņš",
      email: "janis.ozols@frizieris.local",
      bio: "",
      active: "on",
    }));
    expect(state).toEqual({ ok: false, error: "This email address is already registered." });
    expect(snapshot()).toBe(before);
  });

  it("refuses an unknown specialist, changing nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    const state = await updateSpecialist(NONE, form({
      specialistId: "no-such-specialist",
      fullName: "Nobody",
      email: "nobody@example.com",
      bio: "",
      active: "on",
    }));
    expect(state.ok).toBe(false);
    expect(state.error).toBeTruthy();
    expect(snapshot()).toBe(before);
  });
});

describe("manageSpecialistServices", () => {
  it("replaces the specialist's associations with exactly the checked set", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await manageSpecialistServices(NONE, form({
      specialistId: MARIS,
      serviceIds: [KIDS, HAIRCUT],
    }));
    expect(state).toEqual({ ok: true, error: null });

    const rows = getDb()
      .prepare("SELECT service_id FROM ServiceSpecialist WHERE specialist_id = ? ORDER BY service_id")
      .all(MARIS) as { service_id: string }[];
    expect(rows.map((r) => r.service_id)).toEqual([HAIRCUT, KIDS]);

    // The other specialists' rows are untouched: Jānis keeps all four, Edgars all three.
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM ServiceSpecialist WHERE specialist_id = ?").get(JANIS) as { n: number }).n).toBe(4);
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM ServiceSpecialist WHERE specialist_id = ?").get(EDGARS) as { n: number }).n).toBe(3);
  });

  it("clears all of them when no service is checked", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await manageSpecialistServices(NONE, form({ specialistId: EDGARS, serviceIds: [] }));
    expect(state.ok).toBe(true);
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM ServiceSpecialist WHERE specialist_id = ?").get(EDGARS) as { n: number }).n).toBe(0);
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM ServiceSpecialist WHERE specialist_id = ?").get(JANIS) as { n: number }).n).toBe(4);
  });

  it("refuses an unknown specialist, changing nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    const state = await manageSpecialistServices(NONE, form({
      specialistId: "no-such-specialist",
      serviceIds: [HAIRCUT],
    }));
    expect(state.ok).toBe(false);
    expect(state.error).toBeTruthy();
    expect(snapshot()).toBe(before);
  });
});

describe("manageServiceSpecialists", () => {
  it("replaces the service's associations with exactly the checked set", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await manageServiceSpecialists(NONE, form({
      serviceId: STYLING,
      specialistIds: [EDGARS, MARIS],
    }));
    expect(state.ok).toBe(true);
    const ids = getDb()
      .prepare("SELECT specialist_id FROM ServiceSpecialist WHERE service_id = ? ORDER BY specialist_id")
      .all(STYLING) as { specialist_id: string }[];
    expect(ids.map((row) => row.specialist_id)).toEqual([MARIS, EDGARS]);
    // The other services' associations are untouched.
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM ServiceSpecialist WHERE service_id = ?").get(HAIRCUT) as { n: number }).n).toBe(3);
  });

  it("clears the service's associations when no specialist is checked", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await manageServiceSpecialists(NONE, form({ serviceId: STYLING, specialistIds: [] }));
    expect(state.ok).toBe(true);
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM ServiceSpecialist WHERE service_id = ?").get(STYLING) as { n: number }).n).toBe(0);
  });

  it("refuses an unknown specialist id with no partial write, and an unknown service changing nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    const forged = await manageServiceSpecialists(NONE, form({
      serviceId: STYLING,
      specialistIds: [EDGARS, "no-such-specialist"],
    }));
    expect(forged.ok).toBe(false);
    expect(forged.error).toBeTruthy();
    expect(snapshot()).toBe(before);

    const unknownService = await manageServiceSpecialists(NONE, form({ serviceId: "no-such-service", specialistIds: [JANIS] }));
    expect(unknownService.ok).toBe(false);
    expect(unknownService.error).toBeTruthy();
    expect(snapshot()).toBe(before);
  });
});

describe("toggleSpecialist", () => {
  it("flips only the named specialist's active flag", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const db = getDb();
    const beforeOthers = db.prepare("SELECT * FROM Specialist WHERE id != ? ORDER BY id").all(JANIS);

    expect((await toggleSpecialist(NONE, form({ specialistId: JANIS }))).ok).toBe(true);
    expect((db.prepare("SELECT is_active FROM Specialist WHERE id = ?").get(JANIS) as { is_active: number }).is_active).toBe(0);
    expect(db.prepare("SELECT * FROM Specialist WHERE id != ? ORDER BY id").all(JANIS)).toEqual(beforeOthers);

    expect((await toggleSpecialist(NONE, form({ specialistId: JANIS }))).ok).toBe(true);
    expect((db.prepare("SELECT is_active FROM Specialist WHERE id = ?").get(JANIS) as { is_active: number }).is_active).toBe(1);
  });

  it("refuses an unknown specialist", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await toggleSpecialist(NONE, form({ specialistId: "no-such-specialist" }));
    expect(state.ok).toBe(false);
    expect(state.error).toBeTruthy();
  });
});

describe("deleteSpecialist", () => {
  it("keeps a specialist with a confirmed booking, pointing to Deactivate", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const t = new Date(Date.now() + 7 * DAY).toISOString();
    getDb().prepare(
      "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('b1', 'cust1', ?, ?, ?, ?, 'confirmed')",
    ).run(KIDS, EDGARS, t, new Date(Date.parse(t) + 45 * 60_000).toISOString());

    const state = await deleteSpecialist(NONE, form({ specialistId: EDGARS }));
    expect(state).toEqual({
      ok: false,
      error: "This specialist has confirmed bookings and cannot be deleted. Deactivate instead.",
    });
    expect(getDb().prepare("SELECT 1 FROM Specialist WHERE id = ?").get(EDGARS)).toBeTruthy();
    expect(specialistCount()).toBe(3);
  });

  it("keeps a specialist who still offers services, pointing to Manage services", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await deleteSpecialist(NONE, form({ specialistId: JANIS }));
    expect(state).toEqual({
      ok: false,
      error: "This specialist still offers services. Remove the service associations via Manage services before deleting.",
    });
    expect(getDb().prepare("SELECT 1 FROM Specialist WHERE id = ?").get(JANIS)).toBeTruthy();
    expect(specialistCount()).toBe(3);
  });

  it("deletes a specialist whose only booking is cancelled: the confirmed-booking guard is the only booking guard, and the cancelled row goes with the specialist", async () => {
    // The spec's guard is confirmed bookings alone: a cancelled booking does
    // not block. The Booking table's foreign key on specialist_id is
    // enforced and no feature ticket may alter the schema, so the cancelled
    // row - which no one can ever book again - is removed in the same
    // transaction as the specialist.
    jar.set(SESSION_COOKIE, ADMIN);
    setEdgarsFree();
    const t = new Date(Date.now() + 7 * DAY).toISOString();
    getDb().prepare(
      "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status, cancelled_at) VALUES ('cn1', 'cust1', ?, ?, ?, ?, 'cancelled', ?)",
    ).run(KIDS, EDGARS, t, new Date(Date.parse(t) + 45 * 60_000).toISOString(), t);

    const state = await deleteSpecialist(NONE, form({ specialistId: EDGARS }));
    expect(state).toEqual({ ok: true, error: null });
    expect(getDb().prepare("SELECT 1 FROM Specialist WHERE id = ?").get(EDGARS)).toBeUndefined();
    expect(getDb().prepare("SELECT 1 FROM Booking WHERE id = 'cn1'").get()).toBeUndefined();
    expect(specialistCount()).toBe(2);

    // The linked account survives, the way the free-delete case pins it.
    expect(getDb().prepare("SELECT 1 FROM User WHERE id = ?").get(EDGARS_USER)).toBeTruthy();
    expect(sessionUserFromId(EDGARS_USER)?.role).toBe("customer");
  });

  it("keeps a confirmed booking and a cancelled one side by side: the confirmed one blocks, and both survive the refusal", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    setEdgarsFree();
    const t = new Date(Date.now() + 7 * DAY).toISOString();
    const later = new Date(Date.parse(t) + 45 * 60_000).toISOString();
    getDb()
      .prepare(
        "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES ('cf1', 'cust1', ?, ?, ?, ?, 'confirmed')",
      )
      .run(KIDS, EDGARS, t, later);
    getDb()
      .prepare(
        "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status, cancelled_at) VALUES ('cn1', 'cust1', ?, ?, ?, ?, 'cancelled', ?)",
      )
      .run(KIDS, EDGARS, later, new Date(Date.parse(later) + 45 * 60_000).toISOString(), later);

    const state = await deleteSpecialist(NONE, form({ specialistId: EDGARS }));
    expect(state).toEqual({
      ok: false,
      error: "This specialist has confirmed bookings and cannot be deleted. Deactivate instead.",
    });
    expect(getDb().prepare("SELECT 1 FROM Specialist WHERE id = ?").get(EDGARS)).toBeTruthy();
    expect(getDb().prepare("SELECT 1 FROM Booking WHERE id = 'cn1'").get()).toBeTruthy();
    expect(getDb().prepare("SELECT 1 FROM Booking WHERE id = 'cf1'").get()).toBeTruthy();
  });

  it("removes a free specialist, and the linked account survives and still resolves", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    setEdgarsFree();
    const beforeOthers = getDb().prepare("SELECT * FROM Specialist WHERE id != ? ORDER BY id").all(EDGARS);

    const state = await deleteSpecialist(NONE, form({ specialistId: EDGARS }));
    expect(state).toEqual({ ok: true, error: null });
    expect(getDb().prepare("SELECT 1 FROM Specialist WHERE id = ?").get(EDGARS)).toBeUndefined();
    expect(specialistCount()).toBe(2);
    expect(getDb().prepare("SELECT * FROM Specialist WHERE id != ? ORDER BY id").all(EDGARS)).toEqual(beforeOthers);

    // The specialist's own schedule goes with them; the others' does not.
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM WorkingHours WHERE specialist_id = ?").get(EDGARS) as { n: number }).n).toBe(0);
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM Holiday WHERE specialist_id = ?").get(EDGARS) as { n: number }).n).toBe(0);
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM WorkingHours WHERE specialist_id = ?").get(JANIS) as { n: number }).n).toBe(5);

    // The account is kept: it still resolves as an ordinary customer.
    expect(getDb().prepare("SELECT 1 FROM User WHERE id = ?").get(EDGARS_USER)).toBeTruthy();
    expect(sessionUserFromId(EDGARS_USER)?.role).toBe("customer");
  });

  it("answers a foreign-key failure on the delete as the still-offers refusal", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    setEdgarsFree();
    const db = getDb();
    const realPrepare = db.prepare.bind(db);
    vi.spyOn(db, "prepare").mockImplementation(((sql: string) => {
      if (sql.includes("DELETE FROM Specialist")) {
        return { run: () => { throw new Error("FOREIGN KEY constraint failed"); } } as never;
      }
      return realPrepare(sql);
    }) as never);

    const state = await deleteSpecialist(NONE, form({ specialistId: EDGARS }));
    expect(state).toEqual({
      ok: false,
      error: "This specialist still offers services. Remove the service associations via Manage services before deleting.",
    });
    expect(db.prepare("SELECT 1 FROM Specialist WHERE id = ?").get(EDGARS)).toBeTruthy();
  });

  it("refuses an unknown specialist", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const state = await deleteSpecialist(NONE, form({ specialistId: "no-such-specialist" }));
    expect(state.ok).toBe(false);
    expect(state.error).toBeTruthy();
    expect(specialistCount()).toBe(3);
  });
});

describe("the administrator role check", () => {
  it("rejects every operation for a signed-out caller and a customer, changing nothing", async () => {
    setEdgarsFree();
    for (const session of [undefined, "cust1"]) {
      jar.clear();
      if (session) jar.set(SESSION_COOKIE, session);
      const before = snapshot();

      const created = await createSpecialist(NONE, form({
        fullName: "Rūta Bērze", email: "ruta@example.com", password: "ruta1234", bio: "", serviceIds: [HAIRCUT],
      }));
      const updated = await updateSpecialist(NONE, form({
        specialistId: JANIS, fullName: "No", email: "no@example.com", bio: "", active: "on",
      }));
      const managed = await manageSpecialistServices(NONE, form({ specialistId: JANIS, serviceIds: [COLOUR] }));
      const serviceManaged = await manageServiceSpecialists(NONE, form({ serviceId: HAIRCUT, specialistIds: [JANIS] }));
      const toggled = await toggleSpecialist(NONE, form({ specialistId: JANIS }));
      const deleted = await deleteSpecialist(NONE, form({ specialistId: EDGARS }));

      for (const state of [created, updated, managed, serviceManaged, toggled, deleted]) {
        expect(state.ok).toBe(false);
        expect(state.error).toBe("Only an administrator can manage specialists.");
      }
      expect(snapshot()).toBe(before);
    }
  });
});

describe("field validation", () => {
  const INVALID_NAMES = ["", "   "];

  it("create refuses an empty full name and an invalid login email, writing nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    const base = { email: "ruta@example.com", password: "ruta1234", bio: "", serviceIds: [] as string[] };

    for (const fullName of INVALID_NAMES) {
      const state = await createSpecialist(NONE, form({ ...base, fullName }));
      expect(state).toEqual({ ok: false, error: "Name is required." });
    }
    for (const email of ["", "not-an-email"]) {
      const state = await createSpecialist(NONE, form({ ...base, fullName: "Rūta Bērze", email }));
      expect(state).toEqual({ ok: false, error: "Enter a valid email address." });
    }
    expect(snapshot()).toBe(before);
    expect(specialistCount()).toBe(3);
  });

  it("update refuses the same invalid values, changing nothing", async () => {
    jar.set(SESSION_COOKIE, ADMIN);
    const before = snapshot();
    const base = { specialistId: JANIS, email: "janis.senior@example.com", bio: "", active: "on" };

    for (const fullName of INVALID_NAMES) {
      const state = await updateSpecialist(NONE, form({ ...base, fullName }));
      expect(state).toEqual({ ok: false, error: "Name is required." });
    }
    for (const email of ["", "not-an-email"]) {
      const state = await updateSpecialist(NONE, form({ ...base, fullName: "Jānis Ozols", email }));
      expect(state).toEqual({ ok: false, error: "Enter a valid email address." });
    }
    expect(snapshot()).toBe(before);
  });
});
