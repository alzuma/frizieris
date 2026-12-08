"use server";

// The service catalog operations (DEMO-5): create, edit, activate/deactivate
// and delete, called by the administrator's Services screen. Every operation
// re-checks the signed-in person's role here, server-side: the proxy's access
// decision covers page loads, not writes issued from a browser or a script.
// Deleting a service that bookings or specialist assignments still reference
// is refused with the in-use answer; the enforced foreign key on those
// columns is the backstop for a reference that appears after the check.
import { randomUUID } from "node:crypto";
import { revalidateCatalog } from "./catalog-revalidation";
import { getDb } from "./db";
import { getSessionUser, type SessionUser } from "./session";

export type ServiceState = { ok: boolean; error: string | null };

const ERRORS = {
  notAdmin: "Only an administrator can manage services.",
  notFound: "This service no longer exists.",
  // The refusal names both keepers (DEMO-6): a booking references the
  // service, and so does a specialist association. Deactivating hides the
  // service from customers without touching either; removing the
  // associations is the only way to free a service for a delete.
  inUse:
    "This service is still used by bookings or specialist associations. Deactivate it to hide it from customers, or remove its specialist associations first.",
  name: "Name is required.",
  price: "Enter a price greater than 0.",
  duration: "Enter a duration greater than 0.",
} as const;

// The revalidated screen set lives in lib/catalog-revalidation.ts (DEMO-6),
// shared with the specialist actions so both screens and the customer
// screens update on every saved change (NFR1).

// The write lock (FR8): the session user, and only while that user carries
// the administrator role. Returns null for a signed-out or customer caller.
async function requireAdministrator(): Promise<SessionUser | null> {
  const user = await getSessionUser();
  return user && user.role === "administrator" ? user : null;
}

type ParsedFields = {
  name: string;
  description: string;
  priceCents: number;
  durationMinutes: number;
  active: boolean;
  error: string | null;
};

// The form's fields, the way the table stores them: the price in whole cents,
// the duration in whole minutes, both rounded from the entered value. The
// description may stay empty; the table shows a dash where it is missing.
function parseFields(formData: FormData): ParsedFields {
  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const active = formData.get("active") === "on";
  const fields = { name, description, priceCents: 0, durationMinutes: 0, active };

  if (!name) return { ...fields, error: ERRORS.name };

  const priceRaw = String(formData.get("price") ?? "").trim();
  const price = Number.parseFloat(priceRaw);
  const priceCents = priceRaw !== "" && !Number.isNaN(price) && price > 0 ? Math.round(price * 100) : 0;
  if (priceCents < 1) return { ...fields, error: ERRORS.price };

  const durationRaw = String(formData.get("duration") ?? "").trim();
  const duration = Number.parseFloat(durationRaw);
  const durationMinutes =
    durationRaw !== "" && !Number.isNaN(duration) && duration > 0 ? Math.round(duration) : 0;
  if (durationMinutes < 1) return { ...fields, error: ERRORS.duration };

  return { ...fields, priceCents, durationMinutes, error: null };
}

/**
 * Store a new service. A new service starts inactive unless the form's
 * checkbox says otherwise: the administrator activates it deliberately.
 */
export async function createService(_prev: ServiceState, formData: FormData): Promise<ServiceState> {
  if (!(await requireAdministrator())) return { ok: false, error: ERRORS.notAdmin };
  const fields = parseFields(formData);
  if (fields.error) return { ok: false, error: fields.error };

  getDb()
    .prepare(
      "INSERT INTO Service (id, name, description, duration_minutes, price_cents, is_active) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run(
      randomUUID(),
      fields.name,
      fields.description,
      fields.durationMinutes,
      fields.priceCents,
      fields.active ? 1 : 0,
    );

  revalidateCatalog();
  return { ok: true, error: null };
}

/**
 * Replace an existing service's name, description, price, duration and
 * active state with the saved values.
 */
export async function updateService(_prev: ServiceState, formData: FormData): Promise<ServiceState> {
  if (!(await requireAdministrator())) return { ok: false, error: ERRORS.notAdmin };
  const serviceId = String(formData.get("serviceId") ?? "");
  const fields = parseFields(formData);
  if (fields.error) return { ok: false, error: fields.error };

  const db = getDb();
  const existing = db.prepare("SELECT id FROM Service WHERE id = ?").get(serviceId);
  if (!existing) return { ok: false, error: ERRORS.notFound };

  db.prepare(
    "UPDATE Service SET name = ?, description = ?, duration_minutes = ?, price_cents = ?, is_active = ? WHERE id = ?",
  ).run(
    fields.name,
    fields.description,
    fields.durationMinutes,
    fields.priceCents,
    fields.active ? 1 : 0,
    serviceId,
  );

  revalidateCatalog();
  return { ok: true, error: null };
}

/**
 * Flip the active flag of one service: deactivate hides it from customers,
 * activate puts it back. Nothing else on the row is touched.
 */
export async function toggleService(_prev: ServiceState, formData: FormData): Promise<ServiceState> {
  if (!(await requireAdministrator())) return { ok: false, error: ERRORS.notAdmin };
  const serviceId = String(formData.get("serviceId") ?? "");

  const db = getDb();
  const existing = db.prepare("SELECT id FROM Service WHERE id = ?").get(serviceId);
  if (!existing) return { ok: false, error: ERRORS.notFound };

  db.prepare("UPDATE Service SET is_active = 1 - is_active WHERE id = ?").run(serviceId);

  revalidateCatalog();
  return { ok: true, error: null };
}

/**
 * Delete a service nothing references. A service that bookings or specialist
 * associations still point at is kept, with the answer naming both keepers
 * and Deactivate as the supported way to hide it (DEMO-6).
 */
export async function deleteService(_prev: ServiceState, formData: FormData): Promise<ServiceState> {
  if (!(await requireAdministrator())) return { ok: false, error: ERRORS.notAdmin };
  const serviceId = String(formData.get("serviceId") ?? "");

  const db = getDb();
  const existing = db.prepare("SELECT id FROM Service WHERE id = ?").get(serviceId);
  if (!existing) return { ok: false, error: ERRORS.notFound };

  const referenced =
    (db.prepare("SELECT COUNT(*) AS n FROM Booking WHERE service_id = ?").get(serviceId) as { n: number }).n +
    (db.prepare("SELECT COUNT(*) AS n FROM ServiceSpecialist WHERE service_id = ?").get(serviceId) as { n: number }).n;
  if (referenced > 0) return { ok: false, error: ERRORS.inUse };

  try {
    db.prepare("DELETE FROM Service WHERE id = ?").run(serviceId);
  } catch (error) {
    // A reference created after the count check: the enforced foreign key
    // refused the delete, which is the same in-use answer.
    if (error instanceof Error && error.message.includes("FOREIGN KEY")) {
      return { ok: false, error: ERRORS.inUse };
    }
    throw error;
  }

  revalidateCatalog();
  return { ok: true, error: null };
}
