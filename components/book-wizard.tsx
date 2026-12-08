"use client";

// The booking wizard (DEMO-4): service, then specialist, then a date and time,
// then confirmation. A client component because it holds the step-to-step
// state; every rule it enforces is either the availability data the server
// sent it, or the server action that writes (and guards) the booking. The
// success view and the conflict answer come from the createBooking result.
import { useActionState, useState } from "react";
import Link from "next/link";
import { createBooking, loadAvailability, type BookingState } from "@/lib/bookings";
import type { Availability, Slot } from "@/lib/availability";
import { AvailabilityCalendar } from "./availability-calendar";
import { dateLabelFromKey, formatDuration, formatPrice } from "@/lib/format";

export type ServiceItem = {
  id: string;
  name: string;
  description: string;
  durationMinutes: number;
  priceCents: number;
};

export type SpecialistItem = {
  id: string;
  fullName: string;
  bio: string;
};

function StepMarker({ current, total }: { current: number; total: number }) {
  return (
    <ol className="steps" aria-label={`Step ${current} of ${total}`}>
      {Array.from({ length: total }, (_, i) => i + 1).map((n) => (
        <li key={n} className={`step${n <= current ? " current" : ""}`} aria-current={n === current ? "step" : undefined}>
          <span className="step-num">{n}</span>
        </li>
      ))}
    </ol>
  );
}

type WizardProps = {
  services: ServiceItem[];
  offerings: Record<string, SpecialistItem[]>;
  initialServiceId: string | null;
};

export function BookWizard(props: WizardProps) {
  // "Book another" remounts the wizard (bumping the key), which resets every
  // piece of state, including the server-action result, so the next booking
  // starts clean instead of seeing a stale success.
  const [runId, setRunId] = useState(0);
  return <Wizard key={runId} {...props} onBookAnother={() => setRunId((n) => n + 1)} />;
}

function Wizard({ services, offerings, initialServiceId, onBookAnother }: WizardProps & { onBookAnother: () => void }) {
  const [serviceId, setServiceId] = useState<string | null>(initialServiceId);
  const [specialistId, setSpecialistId] = useState<string | null>(null);
  const [avail, setAvail] = useState<Availability | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<Slot | null>(null);

  const [bookState, confirmAction, bookingPending] = useActionState<BookingState, FormData>(
    createBooking,
    { ok: false, error: null },
  );

  const service = services.find((s) => s.id === serviceId) ?? null;
  const specialists = serviceId ? (offerings[serviceId] ?? []) : [];
  const specialist = specialists.find((s) => s.id === specialistId) ?? null;
  const slots = selectedDate && avail ? (avail.days[selectedDate] ?? []) : [];

  const chooseService = (id: string) => {
    setServiceId(id);
    setSpecialistId(null);
    setSelectedDate(null);
    setSelectedSlot(null);
    setAvail(null);
  };

  const chooseSpecialist = async (id: string) => {
    if (!serviceId) return;
    setSpecialistId(id);
    setSelectedDate(null);
    setSelectedSlot(null);
    setLoadingSlots(true);
    const a = await loadAvailability(serviceId, id);
    setAvail(a);
    setLoadingSlots(false);
  };

  const backToService = () => {
    setServiceId(null);
    setSpecialistId(null);
    setSelectedDate(null);
    setSelectedSlot(null);
    setAvail(null);
  };

  const backToSpecialist = () => {
    setSpecialistId(null);
    setSelectedDate(null);
    setSelectedSlot(null);
    setAvail(null);
  };

  const startOver = () => onBookAnother();

  // The success view replaces the flow once the booking is confirmed.
  if (bookState.ok && service && specialist && selectedDate && selectedSlot) {
    return (
      <div className="book success">
        <div className="success-mark" aria-hidden="true">
          &#10003;
        </div>
        <h1>You&rsquo;re booked in</h1>
        <p className="success-lead">
          {service.name} with {specialist.fullName}
        </p>
        <p className="success-when">
          {dateLabelFromKey(selectedDate)} at {selectedSlot.time}
        </p>
        <p className="success-price">
          {formatPrice(service.priceCents)} &middot; {formatDuration(service.durationMinutes)}
        </p>
        <div className="success-actions">
          <Link className="btn-primary btn-block" href="/bookings">
            View my bookings
          </Link>
          <button type="button" className="btn-ghost" onClick={startOver}>
            Book another
          </button>
        </div>
      </div>
    );
  }

  // Step 1: choose a service.
  if (!service) {
    return (
      <div className="book">
        <div className="book-head">
          <StepMarker current={1} total={3} />
          <h1>Choose a service</h1>
        </div>
        <div className="choice-list">
          {services.map((s) => (
            <button key={s.id} type="button" className="choice" onClick={() => chooseService(s.id)}>
              <span className="choice-main">
                <span className="choice-title">{s.name}</span>
                <span className="choice-desc">{s.description}</span>
              </span>
              <span className="choice-meta">
                <span className="choice-duration">{formatDuration(s.durationMinutes)}</span>
                <span className="choice-price">{formatPrice(s.priceCents)}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // Step 2: choose a specialist.
  if (!specialist) {
    return (
      <div className="book">
        <div className="book-head">
          <StepMarker current={2} total={3} />
          <h1>Choose a specialist</h1>
          <p className="book-sub">
            {service.name} &middot; {formatDuration(service.durationMinutes)} &middot; {formatPrice(service.priceCents)}
          </p>
        </div>
        {specialists.length === 0 ? (
          <p className="empty">No specialists offer {service.name} right now.</p>
        ) : (
          <div className="choice-list">
            {specialists.map((sp) => (
              <button key={sp.id} type="button" className="choice choice-specialist" onClick={() => chooseSpecialist(sp.id)}>
                <span className="choice-initials" aria-hidden="true">
                  {initials(sp.fullName)}
                </span>
                <span className="choice-main">
                  <span className="choice-title">{sp.fullName}</span>
                  <span className="choice-desc">{sp.bio}</span>
                </span>
              </button>
            ))}
          </div>
        )}
        <button type="button" className="back-link" onClick={backToService}>
          &larr; Back to services
        </button>
      </div>
    );
  }

  // Step 3: choose a date and time, then confirm.
  return (
    <div className="book">
      <div className="book-head">
        <StepMarker current={3} total={3} />
        <h1>Choose a date and time</h1>
        <p className="book-sub">
          {service.name} with {specialist.fullName}
        </p>
      </div>

      <div className="time-grid">
        <div className="time-cal">
          {loadingSlots ? (
            <p className="empty">Loading times&hellip;</p>
          ) : avail && Object.keys(avail.days).length === 0 ? (
            <p className="empty">No free times for {specialist.fullName} in the coming month.</p>
          ) : avail ? (
            <AvailabilityCalendar
              key={specialist.id}
              avail={avail}
              selectedDate={selectedDate}
              onSelectDate={(d) => {
                setSelectedDate(d);
                setSelectedSlot(null);
              }}
            />
          ) : null}
        </div>

        <div className="time-slots">
          {!selectedDate ? (
            <p className="empty">Pick a day to see the free times.</p>
          ) : slots.length === 0 ? (
            <p className="empty">No free times on {dateLabelFromKey(selectedDate)}.</p>
          ) : (
            <>
              <p className="slots-title">{dateLabelFromKey(selectedDate)}</p>
              <div className="slot-grid">
                {slots.map((slot) => (
                  <button
                    key={slot.startUtc}
                    type="button"
                    className={`slot${selectedSlot?.startUtc === slot.startUtc ? " selected" : ""}`}
                    aria-pressed={selectedSlot?.startUtc === slot.startUtc}
                    onClick={() => setSelectedSlot(slot)}
                  >
                    {slot.time}
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="confirm-box">
            {bookState.error ? (
              <div className="alert alert-error" role="alert">
                {bookState.error}
              </div>
            ) : null}
            <p className="confirm-line">
              {selectedSlot && selectedDate
                ? `${dateLabelFromKey(selectedDate)} at ${selectedSlot.time} · ${formatPrice(service.priceCents)}`
                : "Select a time to confirm."}
            </p>
            <form action={confirmAction}>
              <input type="hidden" name="serviceId" value={service.id} />
              <input type="hidden" name="specialistId" value={specialist.id} />
              <input type="hidden" name="startUtc" value={selectedSlot?.startUtc ?? ""} />
              <button
                type="submit"
                className={`btn-primary btn-block${bookingPending ? " loading" : ""}`}
                disabled={!selectedSlot || bookingPending}
              >
                <span className="btn-label">Confirm booking</span>
                {bookingPending ? (
                  <span className="btn-loading">
                    <span className="spinner" aria-hidden="true" />
                    Booking
                  </span>
                ) : null}
              </button>
            </form>
          </div>
        </div>
      </div>

      <button type="button" className="back-link" onClick={backToSpecialist}>
        &larr; Back to specialists
      </button>
    </div>
  );
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}
