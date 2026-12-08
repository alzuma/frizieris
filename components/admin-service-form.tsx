"use client";

// The create and edit service modal (DEMO-5): name, description, price in
// EUR, duration in minutes and the active checkbox, wired to the create or
// update server action. The fields are checked here before any write, the
// way the server checks them - the server's check is the enforcement point,
// this one is what the administrator sees first, under each field, with the
// typed values kept. It closes without saving on Cancel, the close x, a
// click on the dimmed area, or the Escape key; a save closes it, re-renders
// the list and hands the confirmation message up for the toast.
import { useEffect, useState } from "react";
import { useActionState } from "react";
import { createService, updateService, type ServiceState } from "@/lib/services";

export type ServiceItem = {
  id: string;
  name: string;
  description: string;
  durationMinutes: number;
  priceCents: number;
  active: boolean;
  specialists: { id: string; name: string; active: boolean }[];
};

const FIELD_ERRORS = {
  name: "Name is required.",
  price: "Enter a price greater than 0.",
  duration: "Enter a duration greater than 0.",
};

type FieldErrors = Partial<Record<"name" | "price" | "duration", string>>;

type FormProps = {
  // null opens the modal for a new service, with the checkbox unticked
  service: ServiceItem | null;
  onClose: () => void;
  onSaved: (message: string) => void;
};

export function ServiceFormModal({ service, onClose, onSaved }: FormProps) {
  const action = service ? updateService : createService;
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  // The save's outcome is handled in the action's own callback: on success
  // the message goes up for the toast and the modal closes, on a refusal
  // the error renders in the card and the typed values stay.
  async function handleSave(_prev: ServiceState, formData: FormData): Promise<ServiceState> {
    const state = await action(_prev, formData);
    if (state.ok) {
      onSaved(service ? "Service updated." : "Service added.");
      onClose();
    }
    return state;
  }
  const [state, formAction, pending] = useActionState<ServiceState, FormData>(handleSave, {
    ok: false,
    error: null,
  });

  // The Escape key closes without saving, wherever the focus is.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  function validate(event: React.FormEvent<HTMLFormElement>) {
    const data = new FormData(event.currentTarget);
    const errors: FieldErrors = {};

    if (!String(data.get("name") ?? "").trim()) errors.name = FIELD_ERRORS.name;

    const priceRaw = String(data.get("price") ?? "").trim();
    const price = Number.parseFloat(priceRaw);
    if (priceRaw === "" || Number.isNaN(price) || price <= 0 || Math.round(price * 100) < 1) {
      errors.price = FIELD_ERRORS.price;
    }

    const durationRaw = String(data.get("duration") ?? "").trim();
    const duration = Number.parseFloat(durationRaw);
    if (durationRaw === "" || Number.isNaN(duration) || duration <= 0 || Math.round(duration) < 1) {
      errors.duration = FIELD_ERRORS.duration;
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) event.preventDefault();
  }

  return (
    <div
      className="svc-modal-overlay"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="svc-modal-card" role="dialog" aria-modal="true">
        <header className="svc-modal-head">
          <h2>{service ? `Edit service: ${service.name}` : "New service"}</h2>
          <button type="button" className="svc-modal-x" onClick={onClose} aria-label="Close">
            &#215;
          </button>
        </header>

        <form action={formAction} onSubmit={validate} noValidate>
          {service ? <input type="hidden" name="serviceId" value={service.id} /> : null}

          <div className="svc-modal-body">
            {state.error ? (
              <div className="alert alert-error" role="alert">
                {state.error}
              </div>
            ) : null}

            <div className="field">
              <label htmlFor="svc-name">Name *</label>
              <input id="svc-name" name="name" autoFocus defaultValue={service?.name ?? ""} />
              {fieldErrors.name ? <p className="field-error">{fieldErrors.name}</p> : null}
            </div>

            <div className="field">
              <label htmlFor="svc-description">Description</label>
              <textarea
                id="svc-description"
                name="description"
                rows={2}
                defaultValue={service?.description ?? ""}
              />
            </div>

            <div className="svc-form-pair">
              <div className="field">
                <label htmlFor="svc-price">Price in EUR *</label>
                <input
                  id="svc-price"
                  name="price"
                  type="number"
                  min="0"
                  step="0.01"
                  defaultValue={service ? service.priceCents / 100 : ""}
                />
                {fieldErrors.price ? <p className="field-error">{fieldErrors.price}</p> : null}
              </div>

              <div className="field">
                <label htmlFor="svc-duration">Duration in minutes *</label>
                <input
                  id="svc-duration"
                  name="duration"
                  type="number"
                  min="1"
                  step="1"
                  defaultValue={service ? service.durationMinutes : ""}
                />
                {fieldErrors.duration ? <p className="field-error">{fieldErrors.duration}</p> : null}
              </div>
            </div>

            <label className="svc-active-check">
              <input type="checkbox" name="active" defaultChecked={service?.active ?? false} />
              Service is active
            </label>
          </div>

          <footer className="svc-modal-foot">
            <button type="button" className="btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className={`btn-primary btn-small${pending ? " loading" : ""}`}
              disabled={pending}
            >
              <span className="btn-label">Save</span>
              {pending ? (
                <span className="btn-loading">
                  <span className="spinner" aria-hidden="true" />
                  Saving
                </span>
              ) : null}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
