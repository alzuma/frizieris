"use client";

// The new-booking and edit-booking modal of the Bookings screen (DEMO-8):
// on the delivered modal shell, the customer picker with the quick
// creation, the service and specialist selects, the date, the time select
// fed by the delivered availability engine, and the optional notes. A
// quick-created customer's password is shown to the administrator once,
// in the result.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useActionState } from "react";
import { WorkingHoursModal } from "./admin-working-hours-modal";
import { BookingCustomerPicker, type CustomerChoice } from "./admin-booking-customer";
import {
  createAdminBooking,
  updateAdminBooking,
  type AdminBookingState,
} from "@/lib/admin-bookings";
import { loadAvailability } from "@/lib/bookings";
import type { DayBooking } from "./admin-bookings-day";

export type CatalogOptions = {
  services: { id: string; name: string }[];
  specialists: { id: string; name: string; serviceIds: string[] }[];
};

const INIT: AdminBookingState = {
  ok: false,
  error: null,
  bookingId: null,
  customerName: null,
  password: null,
  bookingDate: null,
};

// The screen's refusals, the spec's strings: the server returns the same
// words, so the screen and the action can never disagree.
const FIELD = {
  customer: "This customer no longer exists.",
  // The account rule's own words (ACCOUNT_ERRORS.noName in lib/account),
  // repeated here because that module is a server core and cannot be
  // imported from the browser.
  name: "Enter your full name.",
  service: "Pick a service for the booking.",
  specialist: "Pick a specialist for the booking.",
  start: "Pick a valid start time for the booking.",
} as const;

type Props = {
  mode: "create" | "edit";
  booking?: DayBooking;
  initialDate: string; // the day being viewed, or today from the month
  services: CatalogOptions["services"];
  specialists: CatalogOptions["specialists"];
  onClose: () => void;
};

export function AdminBookingForm({ mode, booking, initialDate, services, specialists, onClose }: Props) {
  const router = useRouter();

  const [customer, setCustomer] = useState<CustomerChoice>(
    mode === "edit" && booking
      ? {
          mode: "existing",
          customer: { id: booking.customerId, fullName: booking.customerName, phone: booking.customerPhone },
        }
      : { mode: "existing", customer: null },
  );
  const [serviceId, setServiceId] = useState(mode === "edit" && booking ? booking.serviceId : "");
  const [specialistId, setSpecialistId] = useState(mode === "edit" && booking ? booking.specialistId : "");
  const [date, setDate] = useState(mode === "edit" && booking ? booking.date : initialDate);
  const [time, setTime] = useState(mode === "edit" ? (booking?.start ?? "") : "");
  const [notes, setNotes] = useState(mode === "edit" ? (booking?.notes ?? "") : "");
  // The engine's answer, kept with the selections it was asked for, so a
  // late answer to an earlier selection never renders as the current one.
  const [availability, setAvailability] = useState<{
    serviceId: string;
    specialistId: string;
    date: string;
    times: string[];
  } | null>(null);
  const [fieldError, setFieldError] = useState<{
    customer?: string;
    name?: string;
    service?: string;
    specialist?: string;
    start?: string;
  }>({});
  const [done, setDone] = useState<{ name: string; password: string; date: string } | null>(null);

  // The edit's own time stays on screen only while the booking's original
  // selection is the one shown: a changed date, service or specialist is a
  // new availability question, answered without the old time.
  const originalSelection =
    mode === "edit" &&
    booking !== undefined &&
    booking !== null &&
    serviceId === booking.serviceId &&
    specialistId === booking.specialistId &&
    date === booking.date;

  // The offered times: the engine's answer for the chosen service,
  // specialist and date, the edited booking's own overlap excluded (P1).
  useEffect(() => {
    if (serviceId === "" || specialistId === "" || date === "") return;
    let active = true;
    void loadAvailability(serviceId, specialistId, mode === "edit" ? booking?.id : undefined).then((result) => {
      if (!active) return;
      const offered = (result.days[date] ?? []).map((slot) => slot.time);
      setAvailability({ serviceId, specialistId, date, times: offered });
      // A time the engine no longer offers is dropped, except the edit's
      // own time while its original selection is on screen.
      setTime((current) => {
        if (current === "") return current;
        if (offered.includes(current)) return current;
        if (originalSelection && current === booking?.start) return current;
        return "";
      });
    });
    return () => {
      active = false;
    };
    // mode and booking are fixed for this mount: the parent mounts a new
    // form for every open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serviceId, specialistId, date]);

  const specialistOptions = specialists.filter((s) => serviceId === "" || s.serviceIds.includes(serviceId));
  const readyTimes =
    availability &&
    availability.serviceId === serviceId &&
    availability.specialistId === specialistId &&
    availability.date === date
      ? availability.times
      : null;
  const timeOptions =
    readyTimes === null
      ? []
      : originalSelection && time !== "" && !readyTimes.includes(time)
        ? [...readyTimes, time]
        : readyTimes;

  function onServiceChange(value: string) {
    setServiceId(value);
    const options = specialists.filter((s) => s.serviceIds.includes(value));
    if (specialistId !== "" && !options.some((s) => s.id === specialistId)) setSpecialistId("");
    setFieldError((current) => ({ ...current, service: undefined }));
  }

  async function handleSave(_prev: AdminBookingState, formData: FormData): Promise<AdminBookingState> {
    const state =
      mode === "edit" ? await updateAdminBooking(_prev, formData) : await createAdminBooking(_prev, formData);
    if (state.ok) {
      if (state.password) {
        setDone({ name: state.customerName ?? "", password: state.password, date: state.bookingDate ?? "" });
      } else {
        goToDate(state.bookingDate ?? "");
      }
    }
    return state;
  }
  const [state, formAction, pending] = useActionState(handleSave, INIT);

  function goToDate(dateKey: string) {
    onClose();
    if (dateKey !== "") router.push(`/admin/bookings?date=${dateKey}`);
  }

  // The screen's own missing-selection refusals, before anything reaches
  // the server.
  function validate(event: React.FormEvent<HTMLFormElement>) {
    const errors: typeof fieldError = {};
    if (customer.mode === "existing" && customer.customer === null) errors.customer = FIELD.customer;
    if (customer.mode === "new" && customer.name.trim() === "") errors.name = FIELD.name;
    if (serviceId === "") errors.service = FIELD.service;
    if (specialistId === "") errors.specialist = FIELD.specialist;
    if (date === "" || time === "") errors.start = FIELD.start;
    setFieldError(errors);
    if (Object.keys(errors).length > 0) event.preventDefault();
  }

  return (
    <WorkingHoursModal
      title={mode === "edit" && booking ? `Edit booking · ${booking.customerName}` : "New booking"}
      onClose={onClose}
    >
      {done ? (
        <div className="bk-done svc-modal-body">
          <div className="alert alert-success" role="status">
            Booking saved for {done.name}.
          </div>
          <p className="bk-done-text">
            The customer&apos;s password is <code className="bk-pass">{done.password}</code>. Share it once; it
            will not be shown again.
          </p>
          <footer className="bk-foot">
            <button type="button" className="btn-primary btn-small" onClick={() => goToDate(done.date)}>
              Done
            </button>
          </footer>
        </div>
      ) : (
        <form action={formAction} onSubmit={validate} noValidate>
          <input type="hidden" name="mode" value={customer.mode} />
          {customer.mode === "existing" ? (
            <input type="hidden" name="customerId" value={customer.customer?.id ?? ""} />
          ) : (
            <>
              <input type="hidden" name="newName" value={customer.name} />
              <input type="hidden" name="newEmail" value={customer.email} />
              <input type="hidden" name="newPhone" value={customer.phone} />
            </>
          )}
          {mode === "edit" && booking ? <input type="hidden" name="bookingId" value={booking.id} /> : null}
          <input type="hidden" name="serviceId" value={serviceId} />
          <input type="hidden" name="specialistId" value={specialistId} />
          <input type="hidden" name="date" value={date} />
          <input type="hidden" name="time" value={time} />
          <input type="hidden" name="notes" value={notes} />

          <div className="svc-modal-body">
          {state.error ? (
            <div className="alert alert-error" role="alert">
              {state.error}
            </div>
          ) : null}

          <div className="field">
            <label htmlFor="bk-customer">Customer</label>
            <BookingCustomerPicker
              value={customer}
              onChange={setCustomer}
              error={fieldError.customer}
              nameError={fieldError.name}
            />
          </div>

          <div className="bk-two-col">
            <div className="field">
              <label htmlFor="bk-service">Service</label>
              <select id="bk-service" value={serviceId} onChange={(event) => onServiceChange(event.target.value)}>
                <option value="">Pick a service</option>
                {services.map((service) => (
                  <option key={service.id} value={service.id}>
                    {service.name}
                  </option>
                ))}
              </select>
              {fieldError.service ? <p className="field-error">{fieldError.service}</p> : null}
            </div>
            <div className="field">
              <label htmlFor="bk-specialist">Specialist</label>
              <select
                id="bk-specialist"
                value={specialistId}
                onChange={(event) => {
                  setSpecialistId(event.target.value);
                  setFieldError((current) => ({ ...current, specialist: undefined }));
                }}
              >
                <option value="">Pick a specialist</option>
                {specialistOptions.map((specialist) => (
                  <option key={specialist.id} value={specialist.id}>
                    {specialist.name}
                  </option>
                ))}
              </select>
              {fieldError.specialist ? <p className="field-error">{fieldError.specialist}</p> : null}
            </div>
          </div>

          <div className="bk-two-col">
            <div className="field">
              <label htmlFor="bk-date">Date</label>
              <input
                id="bk-date"
                type="date"
                value={date}
                onChange={(event) => {
                  setDate(event.target.value);
                  setFieldError((current) => ({ ...current, start: undefined }));
                }}
              />
              {fieldError.start ? <p className="field-error">{fieldError.start}</p> : null}
            </div>
            <div className="field">
              <label htmlFor="bk-time">Time</label>
              <select
                id="bk-time"
                value={time}
                onChange={(event) => {
                  setTime(event.target.value);
                  setFieldError((current) => ({ ...current, start: undefined }));
                }}
              >
                <option value="">
                  {serviceId === "" || specialistId === "" ? "Pick a service and specialist" : "Pick a time"}
                </option>
                {timeOptions.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor="bk-notes">Notes</label>
            <textarea
              id="bk-notes"
              value={notes}
              placeholder="Optional"
              onChange={(event) => setNotes(event.target.value)}
            />
          </div>

          </div>

          <footer className="bk-foot">
            <button type="button" className="btn-ghost btn-small" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className={`btn-primary btn-small${pending ? " loading" : ""}`}
              disabled={pending}
            >
              <span className="btn-label">{mode === "edit" ? "Save changes" : "Save booking"}</span>
              {pending ? (
                <span className="btn-loading">
                  <span className="spinner" aria-hidden="true" />
                </span>
              ) : null}
            </button>
          </footer>
        </form>
      )}
    </WorkingHoursModal>
  );
}
