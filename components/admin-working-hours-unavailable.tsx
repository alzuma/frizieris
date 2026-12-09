"use client";

// The Unavailable times section of the Working hours screen (DEMO-7):
// every unavailable window of the selected specialist, with the three-dot
// row menu (Edit, Delete), the in-row two-step delete confirmation, and the
// create/edit modal. The list reads the stored UTC instants back as shop
// zone labels; the modal sends shop-local wall clocks, which the server
// converts to the instants it stores. The modal's fields are checked before
// any write, the way the server checks them - the server's check is the
// enforcement point, this one is what the administrator sees first, under
// each field, with the typed values kept.
import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import {
  createUnavailableTime,
  updateUnavailableTime,
  deleteUnavailableTime,
  type WorkingHoursState,
} from "@/lib/working-hours";
import { shopDateTimeLabel, utcIsoToShopLocalInput } from "@/lib/shop-time";
import { WorkingHoursModal } from "./admin-working-hours-modal";

export type UnavailableItem = {
  id: string;
  // Stored UTC instants, ISO 8601.
  startsAt: string;
  endsAt: string;
  // The optional reason, as stored ("" when a stored row has none).
  reason: string;
};

const FIELD_ERRORS = {
  start: "Enter when the time starts.",
  end: "Enter when the time ends.",
  order: "The end must be after the start.",
};

type FieldErrors = Partial<Record<"start" | "end", string>>;

type FormMode = { kind: "create" } | { kind: "edit"; window: UnavailableItem };

export function WorkingHoursUnavailable({
  specialistId,
  windows,
}: {
  specialistId: string;
  windows: UnavailableItem[];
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
    const unavailableId = String(formData.get("unavailableId") ?? "");
    const state = await deleteUnavailableTime(_prev, formData);
    if (state.ok) {
      setConfirmId(null);
      setFailedDelete(null);
      showToast("Unavailable time deleted.");
    } else if (state.error) {
      setFailedDelete({ id: unavailableId, error: state.error });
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
        <h2 className="wh-h2">Unavailable times</h2>
        <button type="button" className="btn-primary btn-small" onClick={() => setForm({ kind: "create" })}>
          New unavailable time
        </button>
      </div>

      {windows.length === 0 ? (
        <div className="empty">No unavailable times yet.</div>
      ) : (
        <table className="svc-table">
          <thead>
            <tr>
              <th>Starts at</th>
              <th>Ends at</th>
              <th>Reason</th>
              <th className="svc-actions-head">Actions</th>
            </tr>
          </thead>
          <tbody>
            {windows.map((window) => {
              const start = shopDateTimeLabel(window.startsAt);
              const end = shopDateTimeLabel(window.endsAt);
              const title = `${window.reason || "Unavailable"} (${start.date} ${start.time})`;
              return confirmId === window.id ? (
                <tr key={window.id} className="svc-confirm-row">
                  <td colSpan={4}>
                    <div className="svc-confirm-box">
                      <span>
                        Delete {window.reason ? <>
                          &ldquo;{window.reason}&rdquo;
                        </> : "this time"}?
                      </span>
                      <form action={deleteAction}>
                        <input type="hidden" name="unavailableId" value={window.id} />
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
                      {failedDelete?.id === window.id ? (
                        <p className="svc-confirm-error" role="alert">
                          {failedDelete.error}
                        </p>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ) : (
                <tr key={window.id}>
                  <td>
                    {start.date} {start.time}
                  </td>
                  <td>
                    {end.date} {end.time}
                  </td>
                  <td>{window.reason || "–"}</td>
                  <td className="svc-actions">
                    <span className="svc-kebab">
                      <button
                        type="button"
                        className="svc-kebab-btn"
                        aria-label={`Row actions for ${title}`}
                        aria-haspopup="menu"
                        aria-expanded={menuId === window.id}
                        onClick={() => setMenuId((current) => (current === window.id ? null : window.id))}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <circle cx="12" cy="5" r="1.8" />
                          <circle cx="12" cy="12" r="1.8" />
                          <circle cx="12" cy="19" r="1.8" />
                        </svg>
                      </button>
                      {menuId === window.id ? (
                        <span className="svc-kebab-menu" role="menu">
                          <button
                            type="button"
                            role="menuitem"
                            className="svc-kebab-item"
                            onClick={() => {
                              setMenuId(null);
                              setForm({ kind: "edit", window });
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
                              setConfirmId(window.id);
                            }}
                          >
                            Delete
                          </button>
                        </span>
                      ) : null}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {form ? (
        <UnavailableFormModal
          key={form.kind === "edit" ? form.window.id : "new"}
          specialistId={specialistId}
          window={form.kind === "edit" ? form.window : null}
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
  // null opens the modal for a new unavailable time
  specialistId: string;
  window: UnavailableItem | null;
  onClose: () => void;
  onSaved: (message: string) => void;
};

function UnavailableFormModal({ specialistId, window, onClose, onSaved }: FormProps) {
  const action = window ? updateUnavailableTime : createUnavailableTime;
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  // The save's outcome is handled in the action's own callback: on success
  // the message goes up for the toast and the modal closes, on a refusal
  // the error renders in the card and the typed values stay.
  async function handleSave(_prev: WorkingHoursState, formData: FormData): Promise<WorkingHoursState> {
    const state = await action(_prev, formData);
    if (state.ok) {
      onSaved(window ? "Unavailable time updated." : "Unavailable time added.");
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

    const start = String(data.get("startsAt") ?? "").trim();
    const end = String(data.get("endsAt") ?? "").trim();
    if (!start) errors.start = FIELD_ERRORS.start;
    else if (!end) errors.end = FIELD_ERRORS.end;
    else if (Date.parse(end) <= Date.parse(start)) errors.end = FIELD_ERRORS.order;

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) event.preventDefault();
  }

  return (
    <WorkingHoursModal title={window ? "Edit unavailable time" : "New unavailable time"} onClose={onClose}>
      <form action={formAction} onSubmit={validate} noValidate>
        {window ? (
          <input type="hidden" name="unavailableId" value={window.id} />
        ) : (
          <input type="hidden" name="specialistId" value={specialistId} />
        )}

        <div className="svc-modal-body">
          {state.error ? (
            <div className="alert alert-error" role="alert">
              {state.error}
            </div>
          ) : null}

          <div className="wh-modal-pair">
            <div className="field">
              <label htmlFor="wh-window-start">Starts at *</label>
              <input
                id="wh-window-start"
                name="startsAt"
                type="datetime-local"
                autoFocus
                defaultValue={window ? utcIsoToShopLocalInput(window.startsAt) : ""}
              />
              {fieldErrors.start ? <p className="field-error">{fieldErrors.start}</p> : null}
            </div>

            <div className="field">
              <label htmlFor="wh-window-end">Ends at *</label>
              <input
                id="wh-window-end"
                name="endsAt"
                type="datetime-local"
                defaultValue={window ? utcIsoToShopLocalInput(window.endsAt) : ""}
              />
              {fieldErrors.end ? <p className="field-error">{fieldErrors.end}</p> : null}
            </div>
          </div>

          <div className="field">
            <label htmlFor="wh-window-reason">Reason</label>
            <input id="wh-window-reason" name="reason" defaultValue={window?.reason ?? ""} />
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
