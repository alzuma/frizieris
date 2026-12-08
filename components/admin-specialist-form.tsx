"use client";

// The specialist dialogs of the administrator's Specialists screen (DEMO-6):
// the New and Edit modals (full name, login email, initial password on new
// only, bio, the offered services on new, and the active flag) and the
// Manage services modal (the checked set, which may be empty). Every field
// is kept in state: when a save is refused, React resets the form back to
// its defaults, and a controlled field comes back with the typed value,
// while an uncontrolled one comes back empty. The fields are checked here
// before any write, the way the server checks them - the server's check is
// the enforcement point, this one is what the administrator sees first,
// under each field. Each closes without saving on Cancel, the close x, a
// click on the dimmed area, or the Escape key; a save closes it, re-renders
// the list and hands the confirmation message up for the toast.
import { useEffect, useState } from "react";
import { useActionState } from "react";
import {
  createSpecialist,
  manageSpecialistServices,
  updateSpecialist,
  type SpecialistState,
} from "@/lib/specialists";

export type ServiceOption = { id: string; name: string };

export type SpecialistItem = {
  id: string;
  fullName: string;
  bio: string;
  accountEmail: string;
  services: ServiceOption[];
  active: boolean;
};

const FIELD_ERRORS = {
  name: "Name is required.",
  email: "Email is required.",
  password: "Password is required.",
};

type FormProps = {
  // null opens the modal for a new specialist, with the flag unticked
  specialist: SpecialistItem | null;
  services: ServiceOption[];
  onClose: () => void;
  onSaved: (message: string) => void;
};

export function SpecialistFormModal({ specialist, services, onClose, onSaved }: FormProps) {
  const isEdit = specialist !== null;
  const action = isEdit ? updateSpecialist : createSpecialist;
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<"name" | "email" | "password", string>>>({});
  const [fullName, setFullName] = useState(specialist?.fullName ?? "");
  const [email, setEmail] = useState(specialist?.accountEmail ?? "");
  const [password, setPassword] = useState("");
  const [bio, setBio] = useState(specialist?.bio ?? "");
  const [serviceIds, setServiceIds] = useState<Set<string>>(
    new Set(specialist?.services.map((service) => service.id) ?? []),
  );
  const [active, setActive] = useState(specialist?.active ?? false);

  // The save's outcome is handled in the action's own callback: on success
  // the message goes up for the toast and the modal closes, on a refusal
  // the error renders in the card and the typed values stay.
  async function handleSave(_prev: SpecialistState, formData: FormData): Promise<SpecialistState> {
    const state = await action(_prev, formData);
    if (state.ok) {
      onSaved(isEdit ? "Specialist updated." : "Specialist added.");
      onClose();
    }
    return state;
  }
  const [state, formAction, pending] = useActionState<SpecialistState, FormData>(handleSave, {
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
    const errors: typeof fieldErrors = {};
    if (!fullName.trim()) errors.name = FIELD_ERRORS.name;
    if (!email.trim()) errors.email = FIELD_ERRORS.email;
    if (!isEdit && !password) errors.password = FIELD_ERRORS.password;
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) event.preventDefault();
  }

  function toggleService(id: string) {
    setServiceIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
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
          <h2>{isEdit ? `Edit specialist: ${specialist.fullName}` : "New specialist"}</h2>
          <button type="button" className="svc-modal-x" onClick={onClose} aria-label="Close">
            &#215;
          </button>
        </header>

        <form action={formAction} onSubmit={validate} noValidate>
          {isEdit ? <input type="hidden" name="specialistId" value={specialist.id} /> : null}

          <div className="svc-modal-body">
            {state.error ? (
              <div className="alert alert-error" role="alert">
                {state.error}
              </div>
            ) : null}

            <div className="field">
              <label htmlFor="sp-name">Full name *</label>
              <input
                id="sp-name"
                name="fullName"
                autoFocus
                placeholder="e.g. Rūta Bērze"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
              />
              {fieldErrors.name ? <p className="field-error">{fieldErrors.name}</p> : null}
            </div>

            <div className="field">
              <label htmlFor="sp-email">Email for login *</label>
              <input
                id="sp-email"
                name="email"
                type="email"
                placeholder="name@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
              {fieldErrors.email ? <p className="field-error">{fieldErrors.email}</p> : null}
              {!isEdit ? (
                <span className="sp-hint">
                  A customer account with this email is created together with the specialist.
                </span>
              ) : null}
            </div>

            {!isEdit ? (
              <div className="field">
                <label htmlFor="sp-password">Initial password *</label>
                <input
                  id="sp-password"
                  name="password"
                  type="password"
                  placeholder="Temporary password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                {fieldErrors.password ? <p className="field-error">{fieldErrors.password}</p> : null}
                <span className="sp-hint">
                  The specialist signs in with this and can change it later.
                </span>
              </div>
            ) : null}

            <div className="field">
              <label htmlFor="sp-bio">Bio</label>
              <textarea
                id="sp-bio"
                name="bio"
                rows={2}
                placeholder="A line about the specialist"
                value={bio}
                onChange={(event) => setBio(event.target.value)}
              />
              <span className="sp-hint">Short profile text shown to customers.</span>
            </div>

            {!isEdit ? (
              <fieldset className="sp-checks">
                <legend>Services offered</legend>
                {services.map((service) => (
                  <label key={service.id}>
                    <input
                      type="checkbox"
                      name="serviceIds"
                      value={service.id}
                      checked={serviceIds.has(service.id)}
                      onChange={() => toggleService(service.id)}
                    />
                    {service.name}
                  </label>
                ))}
              </fieldset>
            ) : null}

            <label className="sp-active">
              <input
                type="checkbox"
                name="active"
                checked={active}
                onChange={(event) => setActive(event.target.checked)}
              />
              Specialist is active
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

type ManageProps = {
  specialist: SpecialistItem;
  services: ServiceOption[];
  onClose: () => void;
  onSaved: (message: string) => void;
};

export function ManageServicesModal({ specialist, services, onClose, onSaved }: ManageProps) {
  const [serviceIds, setServiceIds] = useState<Set<string>>(
    new Set(specialist.services.map((service) => service.id)),
  );

  async function handleSave(_prev: SpecialistState, formData: FormData): Promise<SpecialistState> {
    const state = await manageSpecialistServices(_prev, formData);
    if (state.ok) {
      onSaved("Services updated.");
      onClose();
    }
    return state;
  }
  const [state, formAction, pending] = useActionState<SpecialistState, FormData>(handleSave, {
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

  function toggleService(id: string) {
    setServiceIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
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
          <h2>{`Manage services \u00B7 ${specialist.fullName}`}</h2>
          <button type="button" className="svc-modal-x" onClick={onClose} aria-label="Close">
            &#215;
          </button>
        </header>

        <form action={formAction} noValidate>
          <input type="hidden" name="specialistId" value={specialist.id} />

          <div className="svc-modal-body">
            {state.error ? (
              <div className="alert alert-error" role="alert">
                {state.error}
              </div>
            ) : null}

            <fieldset className="sp-checks">
              <legend>Services offered</legend>
              {services.map((service) => (
                <label key={service.id}>
                  <input
                    type="checkbox"
                    name="serviceIds"
                    value={service.id}
                    checked={serviceIds.has(service.id)}
                    onChange={() => toggleService(service.id)}
                  />
                  {service.name}
                </label>
              ))}
            </fieldset>
            <span className="sp-hint">
              Uncheck a service to stop offering it. The change is visible to customers
              immediately.
            </span>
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
