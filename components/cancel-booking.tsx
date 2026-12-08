"use client";

// The cancel button on one booking (DEMO-4). A tiny client component that owns
// the pending and error state of the cancelBooking action: while it runs the
// button is disabled, and if the server refuses - already started, already
// cancelled, not yours - the reason shows right under the button. A success
// revalidates the page and the card re-renders as cancelled, so this
// component is simply gone.
import { useActionState } from "react";
import { cancelBooking, type BookingState } from "@/lib/bookings";

export function CancelBooking({ bookingId }: { bookingId: string }) {
  const [state, formAction, pending] = useActionState<BookingState, FormData>(cancelBooking, {
    ok: false,
    error: null,
  });

  return (
    <div className="cancel">
      <form action={formAction}>
        <input type="hidden" name="bookingId" value={bookingId} />
        <button type="submit" className={`btn-cancel${pending ? " loading" : ""}`} disabled={pending}>
          <span className="btn-label">Cancel booking</span>
          {pending ? (
            <span className="btn-loading">
              <span className="spinner" aria-hidden="true" />
              Cancelling
            </span>
          ) : null}
        </button>
      </form>
      {state.error ? (
        <p className="cancel-error" role="alert">
          {state.error}
        </p>
      ) : null}
    </div>
  );
}
