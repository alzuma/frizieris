"use server";

// The administrator's booking management (DEMO-8): the server actions behind
// /admin/bookings - manual create (with the quick customer creation), edit
// and cancel of confirmed bookings, plus the customer search the modal's
// combobox asks. Every successful write revalidates the shared catalog set,
// so the change is visible in the customer's screens at once.
//
// Validation is the spec's fixed list, in order: the service, the specialist,
// the assignment between them, the customer, the start time and the slot.
// The last one asks the delivered availability engine, whose refusal covers
// the working window, the holidays, the unavailable times, the grid and the
// other confirmed bookings; the schema's overlap trigger stays the last line
// of defence against a same-instant write.
import { randomUUID } from "node:crypto";
import { getDb } from "./db";
import { getSessionUser } from "./session";
import { getAvailability } from "./availability";
import { shopLocalToUtcIso } from "./shop-time";
import { generatePassword } from "./password";
import { ACCOUNT_ERRORS, checkAccountRules, createCustomerAccount } from "./account";
import { revalidateCatalog } from "./catalog-revalidation";

export type CustomerMatch = { id: string; fullName: string; phone: string | null };

export type AdminBookingState = {
  ok: boolean;
  error: string | null;
  bookingId: string | null;
  customerName: string | null;
  // Set only when the booking was saved for a just-created customer account:
  // the temporary password, shown to the administrator exactly once.
  password: string | null;
  // The shop-zone date key the booking landed on, so the screen can go to
  // the booking's day view.
  bookingDate: string | null;
};

export type CancelBookingState = { ok: boolean; error: string | null };

const ERRORS = {
  notAdmin: "Only an administrator can manage bookings.",
  serviceMissing: "Pick a service for the booking.",
  serviceGone: "This service is no longer available.",
  specialistMissing: "Pick a specialist for the booking.",
  specialistGone: "This specialist is no longer available.",
  noAssignment: "This specialist does not offer that service.",
  customerGone: "This customer no longer exists.",
  startInvalid: "Pick a valid start time for the booking.",
  slotTaken: "This time has just been taken. Please pick another.",
  bookingGone: "This booking no longer exists.",
} as const;

function fail(error: string): AdminBookingState {
  return { ok: false, error, bookingId: null, customerName: null, password: null, bookingDate: null };
}

// The one place the account + booking writes run: BEGIN/COMMIT with a
// ROLLBACK on any throw, the same way lib/working-hours.ts does it.
function withDbTransaction<T>(work: () => T): T {
  const db = getDb();
  db.exec("BEGIN");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

// The one guard the whole set of actions goes through (DEMO-6 pattern):
// without a session, or with a customer session, nothing in this module
// writes anything.
async function requireAdministrator(): Promise<true | string> {
  const session = await getSessionUser();
  if (!session) return ERRORS.notAdmin;
  if (session.role !== "administrator") return ERRORS.notAdmin;
  return true;
}

// ---------- The shared validation ----------

type ExistingCustomer = { kind: "existing"; customerId: string; name: string };
type NewCustomer = { kind: "new"; fullName: string; email: string; phone: string; password: string };
type CustomerChoice = ExistingCustomer | NewCustomer;

// The customer the form names: an existing customer account - never a
// specialist's account, which the combobox keeps out of the list as well -
// or the quick creation's new one, already through the delivered account
// rules with its generated password.
function readCustomerChoice(formData: FormData): CustomerChoice | { kind: "refused"; error: string } {
  const db = getDb();
  if (String(formData.get("mode") ?? "").trim() === "new") {
    const fullName = String(formData.get("newName") ?? "").trim();
    const email = String(formData.get("newEmail") ?? "").trim();
    const phone = String(formData.get("newPhone") ?? "").trim();
    const password = generatePassword();
    const rules = checkAccountRules({ fullName, email, password });
    if ("error" in rules) return { kind: "refused", error: rules.error };
    return { kind: "new", fullName, email, phone, password };
  }
  const customerId = String(formData.get("customerId") ?? "").trim();
  const row = db
    .prepare(
      `SELECT u.id, u.full_name
       FROM User u
       WHERE u.id = ? AND u.role = 'customer'
         AND NOT EXISTS (SELECT 1 FROM Specialist s WHERE s.user_id = u.id)`,
    )
    .get(customerId) as { id: string; full_name: string } | undefined;
  if (!row) return { kind: "refused", error: ERRORS.customerGone };
  return { kind: "existing", customerId: row.id, name: row.full_name };
}

function isValidDateKey(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

type ResolvedForm =
  | {
      kind: "ok";
      serviceId: string;
      specialistId: string;
      customer: CustomerChoice;
      date: string;
      startUtc: string;
      endsUtc: string;
      notes: string | null;
    }
  | { kind: "refused"; error: string };

// Everything a create or an update must be true before anything is written,
// in the spec's order. The slot check is the engine's: the start must be one
// of the slots the engine offers for the chosen date, which covers the
// window, the holidays, the unavailable times, the 30-minute grid and the
// other confirmed bookings in one.
function resolveForm(formData: FormData, excludeBookingId: string | undefined): ResolvedForm {
  const db = getDb();

  const serviceId = String(formData.get("serviceId") ?? "").trim();
  if (!serviceId) return { kind: "refused", error: ERRORS.serviceMissing };
  const service = db
    .prepare("SELECT id, duration_minutes FROM Service WHERE id = ? AND is_active = 1")
    .get(serviceId) as { id: string; duration_minutes: number } | undefined;
  if (!service) return { kind: "refused", error: ERRORS.serviceGone };

  const specialistId = String(formData.get("specialistId") ?? "").trim();
  if (!specialistId) return { kind: "refused", error: ERRORS.specialistMissing };
  const specialist = db.prepare("SELECT id FROM Specialist WHERE id = ? AND is_active = 1").get(specialistId);
  if (!specialist) return { kind: "refused", error: ERRORS.specialistGone };

  const assignment = db
    .prepare("SELECT 1 AS x FROM ServiceSpecialist WHERE service_id = ? AND specialist_id = ?")
    .get(serviceId, specialistId);
  if (!assignment) return { kind: "refused", error: ERRORS.noAssignment };

  const customer = readCustomerChoice(formData);
  if (customer.kind === "refused") return { kind: "refused", error: customer.error };

  const date = String(formData.get("date") ?? "").trim();
  if (!isValidDateKey(date)) return { kind: "refused", error: ERRORS.startInvalid };
  const time = String(formData.get("time") ?? "").trim();
  // The shape first, then the range: "25:00" has the shape, but a bare
  // Date arithmetic would roll it over into the next day instead of
  // refusing it.
  const [hour, minute] = time.split(":").map(Number);
  if (!/^\d{2}:\d{2}$/.test(time) || hour > 23 || minute > 59) {
    return { kind: "refused", error: ERRORS.startInvalid };
  }
  const startUtc = shopLocalToUtcIso(`${date}T${time}`);
  if (startUtc === null) return { kind: "refused", error: ERRORS.startInvalid };

  const now = new Date();
  // A create must start in the future, an update must not put the booking in
  // the past or in progress: the same line covers both.
  if (Date.parse(startUtc) <= now.getTime()) return { kind: "refused", error: ERRORS.startInvalid };

  const offered = (getAvailability({ serviceId, specialistId, now, excludeBookingId }).days[date] ?? []).some(
    (slot) => slot.startUtc === startUtc,
  );
  if (!offered) return { kind: "refused", error: ERRORS.slotTaken };

  const endsUtc = new Date(Date.parse(startUtc) + service.duration_minutes * 60_000).toISOString();
  const notes = String(formData.get("notes") ?? "").trim();

  return {
    kind: "ok",
    serviceId,
    specialistId,
    customer,
    date,
    startUtc,
    endsUtc,
    notes: notes.length > 0 ? notes : null,
  };
}

// The write half of both actions: the quick-created account (with its phone,
// stored as a dash when left empty) and the booking row, together, in one
// transaction - if either fails, neither is stored.
function storeBooking(
  form: Extract<ResolvedForm, { kind: "ok" }>,
  bookingId: string,
  update: boolean,
): { customerName: string; password: string | null } {
  return withDbTransaction(() => {
    let customerId: string;
    let customerName: string;
    let password: string | null = null;

    if (form.customer.kind === "new") {
      const account = createCustomerAccount({
        fullName: form.customer.fullName,
        email: form.customer.email,
        password: form.customer.password,
      });
      if ("error" in account) throw new Error(account.error);
      getDb()
        .prepare("UPDATE User SET phone = ? WHERE id = ?")
        .run(form.customer.phone.length > 0 ? form.customer.phone : "-", account.userId);
      customerId = account.userId;
      customerName = form.customer.fullName;
      password = form.customer.password;
    } else {
      customerId = form.customer.customerId;
      customerName = form.customer.name;
    }

    if (update) {
      const result = getDb()
        .prepare(
          `UPDATE Booking
           SET customer_id = ?, service_id = ?, specialist_id = ?, starts_at = ?, ends_at = ?, notes = ?
           WHERE id = ? AND status = 'confirmed'`,
        )
        .run(customerId, form.serviceId, form.specialistId, form.startUtc, form.endsUtc, form.notes, bookingId);
      // The read above saw a confirmed booking; a same-instant cancel takes
      // it away before the write, and the spec says that refuses.
      if (result.changes === 0) throw new Error(ERRORS.bookingGone);
      return { customerName, password };
    }

    getDb()
      .prepare(
        `INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status, notes)
         VALUES (?, ?, ?, ?, ?, ?, 'confirmed', ?)`,
      )
      .run(bookingId, customerId, form.serviceId, form.specialistId, form.startUtc, form.endsUtc, form.notes);
    return { customerName, password };
  });
}

// The write errors that can surface from inside the transaction, and the
// string each one is, per the spec.
function failureOf(error: unknown): AdminBookingState | null {
  if (!(error instanceof Error)) return null;
  if (error.message === ACCOUNT_ERRORS.emailTaken) return fail(ACCOUNT_ERRORS.emailTaken);
  if (error.message === ERRORS.bookingGone) return fail(ERRORS.bookingGone);
  if (error.message.includes("Overlapping")) return fail(ERRORS.slotTaken);
  return null;
}

// ---------- The actions ----------

export async function createAdminBooking(_prev: AdminBookingState, formData: FormData): Promise<AdminBookingState> {
  const guard = await requireAdministrator();
  if (guard !== true) return fail(guard);

  const form = resolveForm(formData, undefined);
  if (form.kind === "refused") return fail(form.error);

  const bookingId = randomUUID();
  let stored: { customerName: string; password: string | null };
  try {
    stored = storeBooking(form, bookingId, false);
  } catch (error) {
    const failure = failureOf(error);
    if (failure) return failure;
    throw error;
  }

  revalidateCatalog();
  return {
    ok: true,
    error: null,
    bookingId,
    customerName: stored.customerName,
    password: stored.password,
    bookingDate: form.date,
  };
}

export async function updateAdminBooking(_prev: AdminBookingState, formData: FormData): Promise<AdminBookingState> {
  const guard = await requireAdministrator();
  if (guard !== true) return fail(guard);

  const bookingId = String(formData.get("bookingId") ?? "").trim();
  const booking = getDb().prepare("SELECT id FROM Booking WHERE id = ? AND status = 'confirmed'").get(bookingId);
  if (!booking) return fail(ERRORS.bookingGone);

  // The engine's exclusion is the booking's own id, so the booking's current
  // time stays offered while every other booking still blocks.
  const form = resolveForm(formData, bookingId);
  if (form.kind === "refused") return fail(form.error);

  let stored: { customerName: string; password: string | null };
  try {
    stored = storeBooking(form, bookingId, true);
  } catch (error) {
    const failure = failureOf(error);
    if (failure) return failure;
    throw error;
  }

  revalidateCatalog();
  return {
    ok: true,
    error: null,
    bookingId,
    customerName: stored.customerName,
    password: stored.password,
    bookingDate: form.date,
  };
}

export async function cancelAdminBooking(
  _prev: CancelBookingState,
  formData: FormData,
): Promise<CancelBookingState> {
  const guard = await requireAdministrator();
  if (guard !== true) return { ok: false, error: guard };

  const bookingId = String(formData.get("bookingId") ?? "").trim();
  const result = getDb()
    .prepare("UPDATE Booking SET status = 'cancelled', cancelled_at = ? WHERE id = ? AND status = 'confirmed'")
    .run(new Date().toISOString(), bookingId);
  if (result.changes === 0) return { ok: false, error: ERRORS.bookingGone };

  revalidateCatalog();
  return { ok: true, error: null };
}

// The customer search behind the modal's combobox (DEMO-8): the customer
// accounts that match the term by name or email, never a specialist's
// account. A locked-out caller gets an empty list rather than the directory.
export async function searchCustomers(query: string): Promise<CustomerMatch[]> {
  const guard = await requireAdministrator();
  if (guard !== true) return [];
  const term = query.trim().toLowerCase();
  const rows = getDb()
    .prepare(
      `SELECT u.id, u.full_name, u.phone
       FROM User u
       WHERE u.role = 'customer'
         AND NOT EXISTS (SELECT 1 FROM Specialist s WHERE s.user_id = u.id)
         AND (? = '' OR lower(u.full_name) LIKE '%' || ? || '%' OR lower(u.email) LIKE '%' || ? || '%')
       ORDER BY u.full_name, u.id`,
    )
    .all(term, term, term) as { id: string; full_name: string; phone: string | null }[];
  return rows.map((row) => ({ id: row.id, fullName: row.full_name, phone: row.phone }));
}
