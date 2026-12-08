"use client";

// The Manage specialists dialog of the Services screen (DEMO-6): every
// specialist of the cabinet, in name order, with the inactive ones marked
// - an association to an inactive specialist is kept, the specialist just
// does not offer bookings until reactivated. The checked set starts from
// the service's current associations and may end up empty; saving
// replaces it, toasts "Specialists updated.", and the service row's
// Specialists column follows the re-render. The fields are kept in state,
// the way the specialist dialogs keep theirs: when a save is refused,
// React resets the form back to its defaults, and a controlled field
// comes back with the checked set, while an uncontrolled one would come
// back empty. The dialog closes without saving on Cancel, the close x, a
// click on the dimmed area, or the Escape key.
import { useEffect, useState } from "react";
import { useActionState } from "react";
import { manageServiceSpecialists, type SpecialistState } from "@/lib/specialists";
import type { ServiceItem } from "@/components/admin-service-form";

type Props = {
  service: ServiceItem;
  specialists: { id: string; name: string; active: boolean }[];
  onClose: () => void;
  onSaved: (message: string) => void;
};

export function ServiceSpecialistsModal({ service, specialists, onClose, onSaved }: Props) {
  const [specialistIds, setSpecialistIds] = useState<Set<string>>(
    new Set(service.specialists.map((item) => item.id)),
  );

  async function handleSave(_prev: SpecialistState, formData: FormData): Promise<SpecialistState> {
    const state = await manageServiceSpecialists(_prev, formData);
    if (state.ok) {
      onSaved("Specialists updated.");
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

  function toggle(id: string) {
    setSpecialistIds((current) => {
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
          <h2>{`Specialists \u00B7 ${service.name}`}</h2>
          <button type="button" className="svc-modal-x" onClick={onClose} aria-label="Close">
            &#215;
          </button>
        </header>

        <form action={formAction} noValidate>
          <input type="hidden" name="serviceId" value={service.id} />

          <div className="svc-modal-body">
            {state.error ? (
              <div className="alert alert-error" role="alert">
                {state.error}
              </div>
            ) : null}

            <fieldset className="sp-checks">
              <legend>Specialists who offer this service</legend>
              {specialists.map((specialist) => (
                <label key={specialist.id}>
                  <input
                    type="checkbox"
                    name="specialistIds"
                    value={specialist.id}
                    checked={specialistIds.has(specialist.id)}
                    onChange={() => toggle(specialist.id)}
                  />
                  {specialist.name}
                  {!specialist.active ? " (inactive)" : null}
                </label>
              ))}
            </fieldset>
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
