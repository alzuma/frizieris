"use client";

// The day view of the Bookings screen (DEMO-8): the 09:00-18:00 timescale
// with one column per specialist who has a confirmed booking that day, each
// booking a card with its time range, the Confirmed mark, the customer and
// the service, and the two-step in-card cancel driven by the P2 action.
// Same-time bookings on different specialists stand in their columns beside
// each other; a day without bookings shows the empty state with the create
// entry point.
import { useActionState, useState } from "react";
import Link from "next/link";
import { cancelAdminBooking, type CancelBookingState } from "@/lib/admin-bookings";
import { AdminBookingForm, type CatalogOptions } from "./admin-booking-form";

// One confirmed booking as the day view prints it, the shape the page
// loads; the edit modal pre-fills from it.
export type DayBooking = {
  id: string;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  serviceId: string;
  service: string;
  specialistId: string;
  specialist: string;
  date: string; // the shop date key
  start: string; // "HH:MM"
  end: string; // "HH:MM"
  notes: string | null;
};

type ModalSpec = { mode: "create" } | { mode: "edit"; booking: DayBooking };

type Props = {
  date: string; // the shop date key of the shown day
  label: string; // the header's date line
  bookings: DayBooking[]; // that day's confirmed bookings, by start time
  services: CatalogOptions["services"];
  specialists: CatalogOptions["specialists"];
};

// The timescale: the shop's fixed day, one pixel per minute.
const OPEN_MIN = 9 * 60;
const CLOSE_MIN = 18 * 60;

function toMinutes(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

export function AdminBookingsDay({ date, label, bookings, services, specialists }: Props) {
  const [modal, setModal] = useState<ModalSpec | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  // The confirmation's refusal is shared by every card, so it is stamped
  // with the booking that produced it: an error renders only under the
  // confirmation that asked, and every new ask or keep drops it.
  const [errorFor, setErrorFor] = useState<string | null>(null);
  async function handleCancel(_prev: CancelBookingState, formData: FormData): Promise<CancelBookingState> {
    const state = await cancelAdminBooking(_prev, formData);
    if (state.ok) {
      setConfirmId(null);
      setErrorFor(null);
    } else {
      setErrorFor(typeof formData.get("bookingId") === "string" ? (formData.get("bookingId") as string) : null);
    }
    return state;
  }
  const [cancelState, cancelAction, cancelPending] = useActionState<CancelBookingState, FormData>(handleCancel, {
    ok: false,
    error: null,
  });
  const askCancel = (id: string): void => {
    setErrorFor(null);
    setConfirmId(id);
  };
  const keep = (): void => {
    setErrorFor(null);
    setConfirmId(null);
  };

  // One column per specialist with bookings that day, in the order the
  // first bookings appear.
  const columns: { specialist: string; items: DayBooking[] }[] = [];
  for (const booking of bookings) {
    let column = columns.find((c) => c.specialist === booking.specialistId);
    if (!column) {
      column = { specialist: booking.specialistId, items: [] };
      columns.push(column);
    }
    column.items.push(booking);
  }
  const nameOf = (id: string) => bookings.find((b) => b.specialistId === id)?.specialist ?? "";

  return (
    <div className="svc-frame">
      <Link className="bk-back" href={`/admin/bookings?month=${date.slice(0, 7)}`}>
        &#8592; Back to month
      </Link>
      <div className="svc-head">
        <div>
          <h1>{label}</h1>
          <p className="bk-sub">
            {bookings.length} confirmed {bookings.length === 1 ? "booking" : "bookings"}
          </p>
        </div>
        <button type="button" className="btn-primary btn-small" onClick={() => setModal({ mode: "create" })}>
          + New booking
        </button>
      </div>

      {bookings.length === 0 ? (
        <div className="empty bk-empty">
          <span>No bookings on this day yet.</span>
          <button type="button" className="btn-primary" onClick={() => setModal({ mode: "create" })}>
            + New booking
          </button>
        </div>
      ) : (
        <div className="bk-day">
          <div className="bk-day-head" style={{ gridTemplateColumns: `56px repeat(${columns.length}, 1fr)` }}>
            <span className="bk-gutter-spacer" aria-hidden="true" />
            {columns.map((column) => (
              <span key={column.specialist} className="bk-col-name">
                <span className="bk-sp-dot" aria-hidden="true" />
                {nameOf(column.specialist)}
              </span>
            ))}
          </div>
          <div className="bk-day-body" style={{ gridTemplateColumns: `56px repeat(${columns.length}, 1fr)` }}>
            <div className="bk-gutter" style={{ height: (CLOSE_MIN - OPEN_MIN) + "px" }}>
              {Array.from({ length: (CLOSE_MIN - OPEN_MIN) / 60 + 1 }, (_, i) => (
                <span key={i} style={{ top: i * 60 + "px" }}>
                  {String(9 + i).padStart(2, "0")}:00
                </span>
              ))}
            </div>
            {columns.map((column) => (
              <div key={column.specialist} className="bk-col" style={{ height: (CLOSE_MIN - OPEN_MIN) + "px" }}>
                {column.items.map((booking) => (
                  <BookingCard
                    key={booking.id}
                    booking={booking}
                    confirming={confirmId === booking.id}
                    cancelError={confirmId === booking.id && errorFor === booking.id ? cancelState.error : null}
                    cancelPending={cancelPending && confirmId === booking.id}
                    cancelAction={cancelAction}
                    onAskCancel={() => askCancel(booking.id)}
                    onKeep={keep}
                    onEdit={() => setModal({ mode: "edit", booking })}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {modal ? (
        <AdminBookingForm
          mode={modal.mode}
          booking={modal.mode === "edit" ? modal.booking : undefined}
          initialDate={date}
          services={services}
          specialists={specialists}
          onClose={() => setModal(null)}
        />
      ) : null}
    </div>
  );
}

function BookingCard({
  booking,
  confirming,
  cancelError,
  cancelPending,
  cancelAction,
  onAskCancel,
  onKeep,
  onEdit,
}: {
  booking: DayBooking;
  confirming: boolean;
  cancelError: string | null;
  cancelPending: boolean;
  cancelAction: (formData: FormData) => void;
  onAskCancel: () => void;
  onKeep: () => void;
  onEdit: () => void;
}) {
  const top = Math.max(0, toMinutes(booking.start) - OPEN_MIN) + 1;
  // The card fills its slot and grows below it when the content - the time
  // range, the mark, the customer, the service, the notes and the actions -
  // does not fit a short booking's height.
  const minHeight = Math.max(34, toMinutes(booking.end) - toMinutes(booking.start) - 3);
  return (
    <div className="bk-card" style={{ top: top + "px", minHeight: minHeight + "px" }}>
      <div className="bk-card-time">
        <span>
          {booking.start}&ndash;{booking.end}
        </span>
        {!confirming ? <span className="bk-badge">Confirmed</span> : null}
      </div>
      <div className="bk-card-cust">{booking.customerName}</div>
      <div className="bk-card-svc">{booking.service}</div>
      {booking.notes ? <div className="bk-card-notes">{booking.notes}</div> : null}
      {confirming ? (
        <form className="bk-confirm" action={cancelAction}>
          <span className="bk-confirm-q">Cancel this booking?</span>
          <button type="submit" className="btn-danger btn-small" disabled={cancelPending}>
            Yes, cancel
          </button>
          <button type="button" className="btn-ghost btn-small" onClick={onKeep} disabled={cancelPending}>
            Keep
          </button>
          <input type="hidden" name="bookingId" value={booking.id} />
          {cancelError ? <p className="field-error">{cancelError}</p> : null}
        </form>
      ) : (
        <div className="bk-card-actions">
          <button type="button" className="bk-act" onClick={onEdit}>
            Edit
          </button>
          <button type="button" className="bk-act" onClick={onAskCancel}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
