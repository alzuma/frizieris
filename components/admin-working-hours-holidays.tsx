"use client";

// The Holidays section of the Working hours screen (DEMO-7): every holiday
// of the selected specialist, with the three-dot row menu (Edit, Delete),
// the in-row two-step delete confirmation, and the create/edit modal. The
// modal's fields are checked before any write, the way the server checks
// them - the server's check is the enforcement point, this one is what the
// administrator sees first, under each field, with the typed values kept.
import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import {
  createHoliday,
  updateHoliday,
  deleteHoliday,
  type WorkingHoursState,
} from "@/lib/working-hours";
import { dateLabelFromKey } from "@/lib/shop-time";
import { WorkingHoursModal } from "./admin-working-hours-modal";

export type HolidayItem = {
  id: string;
  // Calendar date, "YYYY-MM-DD".
  date: string;
  // The required name, as stored ("" when a stored row has none).
  name: string;
};

const FIELD_ERRORS = {
  date: "Enter a date for the holiday.",
  name: "Enter a name for the holiday.",
};

type FieldErrors = Partial<Record<"date" | "name", string>>;

type FormMode = { kind: "create" } | { kind: "edit"; holiday: HolidayItem };

export function WorkingHoursHolidays({
  specialistId,
  holidays,
}: {
  specialistId: string;
  holidays: HolidayItem[];
}) {
  const [menuId, setMenuId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [form, setForm] = useState<FormMode | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [failedDelete, setFailedDelete] = useState<{ id: string; error: string } | null>(null);

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = (message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  };
  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  // The delete outcome is handled in the action's own callback: success
  // leaves the confirmation row and toasts, a refusal stays shown on the
  // row that asked for it.
  async function handleDelete(_prev: WorkingHoursState, formData: FormData): Promise<WorkingHoursState> {
    const holidayId = String(formData.get("holidayId") ?? "");
    const state = await deleteHoliday(_prev, formData);
    if (state.ok) {
      setConfirmId(null);
      setFailedDelete(null);
      showToast("Holiday deleted.");
    } else if (state.error) {
      setFailedDelete({ id: holidayId, error: state.error });
    }
    return state;
  }
  const [, deleteAction, deleting] = useActionState<WorkingHoursState, FormData>(handleDelete, {
    ok: false,
    error: null,
  });

  // A click anywhere that is not inside the row's own menu closes it.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || !target.closest(".svc-kebab")) setMenuId(null);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  return (
    <section className="wh-section">
      <div className="wh-section-head">
        <h2 className="wh-h2">Holidays</h2>
        <button type="button" className="btn-primary btn-small" onClick={() => setForm({ kind: "create" })}>
          New holiday
        </button>
      </div>

      {holidays.length === 0 ? (
        <div className="empty">No holidays yet.</div>
      ) : (
        <table className="svc-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Name</th>
              <th className="svc-actions-head">Actions</th>
            </tr>
          </thead>
          <tbody>
            {holidays.map((holiday) =>
              confirmId === holiday.id ? (
                <tr key={holiday.id} className="svc-confirm-row">
                  <td colSpan={3}>
                    <div className="svc-confirm-box">
                      <span>Delete &ldquo;{holiday.name}&rdquo;?</span>
                      <form action={deleteAction}>
                        <input type="hidden" name="holidayId" value={holiday.id} />
                        <button type="submit" className="btn-danger btn-small" disabled={deleting}>
                          Yes, delete
                        </button>
                      </form>
                      <button
                        type="button"
                        className="btn-ghost btn-small"
                        onClick={() => {
                          setConfirmId(null);
                          setFailedDelete(null);
                        }}
                      >
                        Keep
                      </button>
                      {failedDelete?.id === holiday.id ? (
                        <p className="svc-confirm-error" role="alert">
                          {failedDelete.error}
                        </p>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ) : (
                <tr key={holiday.id}>
                  <td>{dateLabelFromKey(holiday.date)}</td>
                  <td className="svc-name">{holiday.name}</td>
                  <td className="svc-actions">
                    <span className="svc-kebab">
                      <button
                        type="button"
                        className="svc-kebab-btn"
                        aria-label={`Row actions for ${holiday.name}`}
                        aria-haspopup="menu"
                        aria-expanded={menuId === holiday.id}
                        onClick={() => setMenuId((current) => (current === holiday.id ? null : holiday.id))}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <circle cx="12" cy="5" r="1.8" />
                          <circle cx="12" cy="12" r="1.8" />
                          <circle cx="12" cy="19" r="1.8" />
                        </svg>
                      </button>
                      {menuId === holiday.id ? (
                        <span className="svc-kebab-menu" role="menu">
                          <button
                            type="button"
                            role="menuitem"
                            className="svc-kebab-item"
                            onClick={() => {
                              setMenuId(null);
                              setForm({ kind: "edit", holiday });
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            className="svc-kebab-item svc-kebab-item-danger"
                            onClick={() => {
                              setMenuId(null);
                              setConfirmId(holiday.id);
                            }}
                          >
                            Delete
                          </button>
                        </span>
                      ) : null}
                    </span>
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      )}

      {form ? (
        <HolidayFormModal
          key={form.kind === "edit" ? form.holiday.id : "new"}
          specialistId={specialistId}
          holiday={form.kind === "edit" ? form.holiday : null}
          onClose={() => setForm(null)}
          onSaved={showToast}
        />
      ) : null}

      {toast ? (
        <div className="svc-toast" role="status">
          {toast}
        </div>
      ) : null}
    </section>
  );
}

type FormProps = {
  // null opens the modal for a new holiday
  specialistId: string;
  holiday: HolidayItem | null;
  onClose: () => void;
  onSaved: (message: string) => void;
};

function HolidayFormModal({ specialistId, holiday, onClose, onSaved }: FormProps) {
  const action = holiday ? updateHoliday : createHoliday;
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  // The save's outcome is handled in the action's own callback: on success
  // the message goes up for the toast and the modal closes, on a refusal
  // the error renders in the card and the typed values stay.
  async function handleSave(_prev: WorkingHoursState, formData: FormData): Promise<WorkingHoursState> {
    const state = await action(_prev, formData);
    if (state.ok) {
      onSaved(holiday ? "Holiday updated." : "Holiday added.");
      onClose();
    }
    return state;
  }
  const [state, formAction, pending] = useActionState<WorkingHoursState, FormData>(handleSave, {
    ok: false,
    error: null,
  });

  function validate(event: React.FormEvent<HTMLFormElement>) {
    const data = new FormData(event.currentTarget);
    const errors: FieldErrors = {};

    const date = String(data.get("date") ?? "").trim();
    if (!date) errors.date = FIELD_ERRORS.date;

    if (!String(data.get("name") ?? "").trim()) errors.name = FIELD_ERRORS.name;

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) event.preventDefault();
  }

  return (
    <WorkingHoursModal title={holiday ? `Edit holiday: ${holiday.name}` : "New holiday"} onClose={onClose}>
      <form action={formAction} onSubmit={validate} noValidate>
        {holiday ? (
          <input type="hidden" name="holidayId" value={holiday.id} />
        ) : (
          <input type="hidden" name="specialistId" value={specialistId} />
        )}

        <div className="svc-modal-body">
          {state.error ? (
            <div className="alert alert-error" role="alert">
              {state.error}
            </div>
          ) : null}

          <div className="field">
            <label htmlFor="wh-holiday-date">Date *</label>
            <input
              id="wh-holiday-date"
              name="date"
              type="date"
              autoFocus
              defaultValue={holiday?.date ?? ""}
            />
            {fieldErrors.date ? <p className="field-error">{fieldErrors.date}</p> : null}
          </div>

          <div className="field">
            <label htmlFor="wh-holiday-name">Name *</label>
            <input id="wh-holiday-name" name="name" defaultValue={holiday?.name ?? ""} />
            {fieldErrors.name ? <p className="field-error">{fieldErrors.name}</p> : null}
          </div>
        </div>

        <footer className="svc-modal-foot">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={`btn-primary btn-small${pending ? " loading" : ""}`} disabled={pending}>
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
    </WorkingHoursModal>
  );
}
