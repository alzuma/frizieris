"use server";

// The booking and cancellation operations (DEMO-4), server actions called by
// the booking wizard and the bookings list. Every check happens here,
// server-side: the signed-in person, that the service and specialist are live
// and actually paired, that the slot is in the future, and - on create - that
// the slot is still free (the schema's overlap trigger is the last line, so a
// booking that lands while two people pick the same slot is refused, not
// written).
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getAvailability, type Availability } from "./availability";
import { getDb } from "./db";
import { getSessionUser } from "./session";

export type BookingState = { ok: boolean; error: string | null };

const ERRORS = {
  signOut: "Sign in to book an appointment.",
  unknownService: "This service is no longer available.",
  unknownSpecialist: "This specialist is no longer available.",
  notOffered: "This specialist does not offer this service.",
  pastSlot: "That time has already passed. Please pick another.",
  conflict: "This time was just taken. Please pick another.",
  notFound: "This booking is no longer available.",
  notOwn: "You can only cancel your own bookings.",
  alreadyCancelled: "This booking is already cancelled.",
  started: "This booking has already started and cannot be cancelled.",
} as const;

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Book a confirmed appointment for the signed-in person: the service, the
 * specialist and the start time arrive as form fields, the start must be in
 * the future, and the overlap trigger is the final guard against a slot taken
 * in the same moment by someone else.
 */
export async function createBooking(_prev: BookingState, formData: FormData): Promise<BookingState> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: ERRORS.signOut };

  const serviceId = String(formData.get("serviceId") ?? "");
  const specialistId = String(formData.get("specialistId") ?? "");
  const startUtc = String(formData.get("startUtc") ?? "");

  const db = getDb();
  const service = db
    .prepare("SELECT id, duration_minutes, is_active FROM Service WHERE id = ?")
    .get(serviceId) as { id: string; duration_minutes: number; is_active: number } | undefined;
  if (!service || !service.is_active) return { ok: false, error: ERRORS.unknownService };

  const specialist = db
    .prepare("SELECT id, is_active FROM Specialist WHERE id = ?")
    .get(specialistId) as { id: string; is_active: number } | undefined;
  if (!specialist || !specialist.is_active) return { ok: false, error: ERRORS.unknownSpecialist };

  const paired = db
    .prepare("SELECT 1 AS x FROM ServiceSpecialist WHERE service_id = ? AND specialist_id = ?")
    .get(serviceId, specialistId);
  if (!paired) return { ok: false, error: ERRORS.notOffered };

  const startsAtMs = Date.parse(startUtc);
  if (Number.isNaN(startsAtMs)) return { ok: false, error: ERRORS.pastSlot };
  if (startsAtMs <= Date.now()) return { ok: false, error: ERRORS.pastSlot };

  const startsAt = new Date(startsAtMs).toISOString();
  const endsAt = new Date(startsAtMs + service.duration_minutes * 60_000).toISOString();

  try {
    db.prepare(
      "INSERT INTO Booking (id, customer_id, service_id, specialist_id, starts_at, ends_at, status) VALUES (?, ?, ?, ?, ?, ?, 'confirmed')",
    ).run(randomUUID(), user.id, serviceId, specialistId, startsAt, endsAt);
  } catch (error) {
    // The overlap trigger aborts a booking into a slot that became occupied.
    if (error instanceof Error && error.message.includes("Overlap")) {
      return { ok: false, error: ERRORS.conflict };
    }
    throw error;
  }

  revalidatePath("/bookings");
  return { ok: true, error: null };
}

/**
 * Cancel a booking the signed-in person made. Only a confirmed booking that is
 * still in the future and belongs to that person is cancelled; anything else
 * is refused with the matching reason.
 */
export async function cancelBooking(_prev: BookingState, formData: FormData): Promise<BookingState> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: ERRORS.signOut };

  const bookingId = String(formData.get("bookingId") ?? "");
  const row = getDb()
    .prepare("SELECT id, customer_id, status, starts_at FROM Booking WHERE id = ?")
    .get(bookingId) as { id: string; customer_id: string; status: string; starts_at: string } | undefined;
  if (!row) return { ok: false, error: ERRORS.notFound };
  if (row.customer_id !== user.id) return { ok: false, error: ERRORS.notOwn };
  if (row.status !== "confirmed") return { ok: false, error: ERRORS.alreadyCancelled };
  if (Date.parse(row.starts_at) <= Date.now()) return { ok: false, error: ERRORS.started };

  getDb()
    .prepare("UPDATE Booking SET status = 'cancelled', cancelled_at = ? WHERE id = ?")
    .run(nowIso(), bookingId);

  revalidatePath("/bookings");
  return { ok: true, error: null };
}

/**
 * The offerable days and slots for the wizard's time step. A thin server
 * action around the pure engine so the client screen can ask for them; the
 * result is plain, serialisable data. The administrator's edit modal (DEMO-8)
 * passes the booking's own id, so the booking's current time stays offered.
 */
export async function loadAvailability(
  serviceId: string,
  specialistId: string,
  excludeBookingId?: string,
): Promise<Availability> {
  return getAvailability({ serviceId, specialistId, excludeBookingId });
}
