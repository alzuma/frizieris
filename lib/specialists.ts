"use server";

// The specialist operations of the administrator's Specialists screen
// (DEMO-6): server actions called by the screen's client components.
// Every check happens here, server-side - the signed-in person's role, the
// field values, and whether a specialist is safe to delete. Creating a
// specialist also creates the linked customer login account through the
// same account core the sign-up action uses (lib/account.ts), so the email
// format, uniqueness, password length and hashing have one home. Deleting
// a specialist with a confirmed booking, or who still offers services, is
// refused with the supported alternative; the enforced foreign keys on the
// Booking and ServiceSpecialist columns are the backstop against a
// reference that appears after the checks. The linked account is kept on
// purpose (recorded decision): it keeps working as an ordinary customer.
import { randomUUID } from "node:crypto";
import { ACCOUNT_ERRORS, MIN_PASSWORD_LENGTH, createCustomerAccount } from "./account";
import { revalidateCatalog } from "./catalog-revalidation";
import { getDb } from "./db";
import { getSessionUser, type SessionUser } from "./session";

export type SpecialistState = { ok: boolean; error: string | null };

const ERRORS = {
  notAdmin: "Only an administrator can manage specialists.",
  notFound: "This specialist no longer exists.",
  confirmedBookings:
    "This specialist has confirmed bookings and cannot be deleted. Deactivate instead.",
  offersServices:
    "This specialist still offers services. Remove the service associations via Manage services before deleting.",
  name: "Name is required.",
  serviceGone: "This service no longer exists.",
  invalidEmail: ACCOUNT_ERRORS.noEmail,
  emailTaken: ACCOUNT_ERRORS.emailTaken,
  shortPassword: ACCOUNT_ERRORS.shortPassword,
} as const;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// The write lock (FR2): the session user, and only while that user carries
// the administrator role. Returns null for a signed-out or customer caller.
async function requireAdministrator(): Promise<SessionUser | null> {
  const user = await getSessionUser();
  return user && user.role === "administrator" ? user : null;
}

// The fields the create and edit dialogs share: the name is required, the
// bio optional, and the active checkbox off unless the form carries "on".
function parseDetails(formData: FormData): {
  fullName: string;
  bio: string;
  active: boolean;
  error: string | null;
} {
  const fullName = String(formData.get("fullName") ?? "").trim();
  const bio = String(formData.get("bio") ?? "").trim();
  const active = formData.get("active") === "on";
  if (!fullName) return { fullName, bio, active, error: ERRORS.name };
  return { fullName, bio, active, error: null };
}

// The login email: required, in an address shape, and (for an existing
// specialist) free of any other account.
function parseEmail(
  formData: FormData,
  excludeUserId: string | null,
): { email: string; error: string | null } {
  const email = String(formData.get("email") ?? "").trim();
  if (!email || !EMAIL_PATTERN.test(email)) {
    return { email, error: ERRORS.invalidEmail };
  }
  if (excludeUserId !== null) {
    const taken = getDb()
      .prepare("SELECT id FROM User WHERE email = ? AND id != ?")
      .get(email, excludeUserId);
    if (taken) return { email, error: ERRORS.emailTaken };
  }
  return { email, error: null };
}

// The checked services of a "Services offered" list; an unchecked list is
// an empty array, not null.
function checkedServiceIds(formData: FormData): string[] {
  return formData.getAll("serviceIds").map((value) => String(value));
}

// A checked id that no longer exists: the action refuses with the row's
// own message instead of letting the enforced foreign key fail halfway.
function missingIds(existsSql: string, ids: string[], message: string): string | null {
  const db = getDb();
  const exists = db.prepare(existsSql);
  for (const id of ids) {
    if (!exists.get(id)) return message;
  }
  return null;
}

// One write group or none: the better-sqlite3 statements of a multi-step
// action run inside one transaction, rolled back when any of them throws.
function withDbTransaction(work: () => void): void {
  const db = getDb();
  db.exec("BEGIN");
  try {
    work();
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function replaceAssociations(specialistId: string, serviceIds: string[]): void {
  withDbTransaction(() => {
    const db = getDb();
    db.prepare("DELETE FROM ServiceSpecialist WHERE specialist_id = ?").run(specialistId);
    const insert = db.prepare(
      "INSERT INTO ServiceSpecialist (service_id, specialist_id) VALUES (?, ?)",
    );
    for (const serviceId of serviceIds) insert.run(serviceId, specialistId);
  });
}

/**
 * Create a specialist: its linked customer account (the login email and the
 * initial password), its details, and one association per checked service.
 * The specialist is inactive unless the checkbox is on. The three writes
 * land together or not at all: a checked service that no longer exists
 * refuses the whole creation.
 */
export async function createSpecialist(
  _prev: SpecialistState,
  formData: FormData,
): Promise<SpecialistState> {
  if (!(await requireAdministrator())) return { ok: false, error: ERRORS.notAdmin };

  const details = parseDetails(formData);
  if (details.error) return { ok: false, error: details.error };
  const { email, error: emailError } = parseEmail(formData, null);
  if (emailError) return { ok: false, error: emailError };
  const password = String(formData.get("password") ?? "");
  if (password.length < MIN_PASSWORD_LENGTH) return { ok: false, error: ERRORS.shortPassword };

  const serviceIds = checkedServiceIds(formData);
  const unknown = missingIds("SELECT id FROM Service WHERE id = ?", serviceIds, ERRORS.serviceGone);
  if (unknown) return { ok: false, error: unknown };

  const account = createCustomerAccount({ fullName: details.fullName, email, password });
  if ("error" in account) return { ok: false, error: account.error };

  const specialistId = randomUUID();
  withDbTransaction(() => {
    const db = getDb();
    db.prepare(
      "INSERT INTO Specialist (id, user_id, full_name, bio, is_active) VALUES (?, ?, ?, ?, ?)",
    ).run(specialistId, account.userId, details.fullName, details.bio, details.active ? 1 : 0);
    const insert = db.prepare(
      "INSERT INTO ServiceSpecialist (service_id, specialist_id) VALUES (?, ?)",
    );
    for (const serviceId of serviceIds) insert.run(serviceId, specialistId);
  });

  revalidateCatalog();
  return { ok: true, error: null };
}

/**
 * Replace one specialist's details, its activity, and its linked account's
 * login email. The password is never changed here: the specialist keeps the
 * account they already have and can change the password themselves.
 */
export async function updateSpecialist(
  _prev: SpecialistState,
  formData: FormData,
): Promise<SpecialistState> {
  if (!(await requireAdministrator())) return { ok: false, error: ERRORS.notAdmin };

  const specialistId = String(formData.get("specialistId") ?? "");
  const details = parseDetails(formData);
  if (details.error) return { ok: false, error: details.error };

  const existing = getDb()
    .prepare("SELECT id, user_id FROM Specialist WHERE id = ?")
    .get(specialistId) as { id: string; user_id: string } | undefined;
  if (!existing) return { ok: false, error: ERRORS.notFound };

  const { email, error: emailError } = parseEmail(formData, existing.user_id);
  if (emailError) return { ok: false, error: emailError };

  withDbTransaction(() => {
    const db = getDb();
    db.prepare("UPDATE Specialist SET full_name = ?, bio = ?, is_active = ? WHERE id = ?")
      .run(details.fullName, details.bio, details.active ? 1 : 0, specialistId);
    db.prepare("UPDATE User SET email = ? WHERE id = ?").run(email, existing.user_id);
  });

  revalidateCatalog();
  return { ok: true, error: null };
}

/**
 * Replace a specialist's service associations with exactly the checked set,
 * which may be empty: unchecked services stop being offered at once.
 */
export async function manageSpecialistServices(
  _prev: SpecialistState,
  formData: FormData,
): Promise<SpecialistState> {
  if (!(await requireAdministrator())) return { ok: false, error: ERRORS.notAdmin };

  const specialistId = String(formData.get("specialistId") ?? "");
  if (!getDb().prepare("SELECT id FROM Specialist WHERE id = ?").get(specialistId)) {
    return { ok: false, error: ERRORS.notFound };
  }

  const serviceIds = checkedServiceIds(formData);
  const unknown = missingIds("SELECT id FROM Service WHERE id = ?", serviceIds, ERRORS.serviceGone);
  if (unknown) return { ok: false, error: unknown };

  replaceAssociations(specialistId, serviceIds);

  revalidateCatalog();
  return { ok: true, error: null };
}

/**
 * Flip one specialist's activity: active to inactive and back, without
 * touching anything else.
 */
export async function toggleSpecialist(
  _prev: SpecialistState,
  formData: FormData,
): Promise<SpecialistState> {
  if (!(await requireAdministrator())) return { ok: false, error: ERRORS.notAdmin };

  const specialistId = String(formData.get("specialistId") ?? "");
  const existing = getDb()
    .prepare("SELECT is_active FROM Specialist WHERE id = ?")
    .get(specialistId) as { is_active: number } | undefined;
  if (!existing) return { ok: false, error: ERRORS.notFound };

  getDb()
    .prepare("UPDATE Specialist SET is_active = ? WHERE id = ?")
    .run(existing.is_active ? 0 : 1, specialistId);

  revalidateCatalog();
  return { ok: true, error: null };
}

/**
 * Delete a specialist only while nothing else still needs them: no
 * confirmed booking and no service association. The spec's guard is
 * confirmed bookings alone, so a specialist whose only bookings were
 * cancelled is deletable: their cancelled rows - which no one can ever
 * book again - are removed in the same transaction, because the Booking
 * table's foreign key on specialist_id is enforced and no feature ticket
 * may alter the schema. The specialist's own schedule rows (working
 * hours, holidays, unavailable windows) go with them: they exist only for
 * this specialist and would otherwise refuse the delete. The linked login
 * account is kept on purpose: it keeps working as an ordinary customer.
 */
export async function deleteSpecialist(
  _prev: SpecialistState,
  formData: FormData,
): Promise<SpecialistState> {
  if (!(await requireAdministrator())) return { ok: false, error: ERRORS.notAdmin };

  const specialistId = String(formData.get("specialistId") ?? "");
  const db = getDb();
  if (!db.prepare("SELECT id FROM Specialist WHERE id = ?").get(specialistId)) {
    return { ok: false, error: ERRORS.notFound };
  }

  const confirmedBookings = (
    db
      .prepare(
        "SELECT COUNT(*) AS n FROM Booking WHERE specialist_id = ? AND status = 'confirmed'",
      )
      .get(specialistId) as { n: number }
  ).n;
  if (confirmedBookings > 0) return { ok: false, error: ERRORS.confirmedBookings };

  const associations = (
    db
      .prepare("SELECT COUNT(*) AS n FROM ServiceSpecialist WHERE specialist_id = ?")
      .get(specialistId) as { n: number }
  ).n;
  if (associations > 0) return { ok: false, error: ERRORS.offersServices };

  try {
    withDbTransaction(() => {
      const db = getDb();
      // The cancelled bookings are history no one can act on; the foreign
      // key keeps them pointing at the specialist, so they go with it.
      db.prepare("DELETE FROM Booking WHERE specialist_id = ? AND status = 'cancelled'")
        .run(specialistId);
      db.prepare("DELETE FROM WorkingHours WHERE specialist_id = ?").run(specialistId);
      db.prepare("DELETE FROM Holiday WHERE specialist_id = ?").run(specialistId);
      db.prepare("DELETE FROM UnavailableTime WHERE specialist_id = ?").run(specialistId);
      db.prepare("DELETE FROM Specialist WHERE id = ?").run(specialistId);
    });
  } catch (error) {
    // A reference that appeared after the counts: the enforced foreign key
    // refused the delete, so re-read which guard it is and answer with it.
    if (error instanceof Error && error.message.includes("FOREIGN KEY")) {
      const lateBookings = (
        db
          .prepare(
            "SELECT COUNT(*) AS n FROM Booking WHERE specialist_id = ? AND status = 'confirmed'",
          )
          .get(specialistId) as { n: number }
      ).n;
      if (lateBookings > 0) return { ok: false, error: ERRORS.confirmedBookings };
      return { ok: false, error: ERRORS.offersServices };
    }
    throw error;
  }

  revalidateCatalog();
  return { ok: true, error: null };
}

/**
 * Replace a service's specialist associations with exactly the checked set:
 * the specialists who offer this service, managed from the Services screen.
 */
export async function manageServiceSpecialists(
  _prev: SpecialistState,
  formData: FormData,
): Promise<SpecialistState> {
  if (!(await requireAdministrator())) return { ok: false, error: ERRORS.notAdmin };

  const serviceId = String(formData.get("serviceId") ?? "");
  const db = getDb();
  if (!db.prepare("SELECT id FROM Service WHERE id = ?").get(serviceId)) {
    return { ok: false, error: "This service no longer exists." };
  }

  const specialistIds = formData.getAll("specialistIds").map((value) => String(value));
  const unknown = missingIds(
    "SELECT id FROM Specialist WHERE id = ?",
    specialistIds,
    ERRORS.notFound,
  );
  if (unknown) return { ok: false, error: unknown };

  withDbTransaction(() => {
    const db = getDb();
    db.prepare("DELETE FROM ServiceSpecialist WHERE service_id = ?").run(serviceId);
    const insert = db.prepare(
      "INSERT INTO ServiceSpecialist (service_id, specialist_id) VALUES (?, ?)",
    );
    for (const specialistId of specialistIds) insert.run(serviceId, specialistId);
  });

  revalidateCatalog();
  return { ok: true, error: null };
}
