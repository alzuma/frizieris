"use client";

// The administrator's Specialists screen (DEMO-6): the whole team in one
// table, active and inactive, with the three-dot row menus (Edit,
// Deactivate/Activate, Manage services, Delete), the in-row two-step delete
// confirmation, and the create/edit and manage-services dialogs. Every write
// goes through the specialist actions, which re-check the role server-side
// and revalidate the catalog screens, so a saved change shows up in this
// table and for customers at once.
import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import {
  deleteSpecialist,
  toggleSpecialist,
  type SpecialistState,
} from "@/lib/specialists";
import {
  ManageServicesModal,
  SpecialistFormModal,
  type ServiceOption,
  type SpecialistItem,
} from "./admin-specialist-form";

type FormMode =
  | { kind: "create" }
  | { kind: "edit"; specialist: SpecialistItem }
  | { kind: "manage"; specialist: SpecialistItem };

function initials(fullName: string): string {
  return fullName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

export function AdminSpecialists({
  specialists,
  services,
}: {
  specialists: SpecialistItem[];
  services: ServiceOption[];
}) {
  const [menuId, setMenuId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [form, setForm] = useState<FormMode | null>(null);
  const [toast, setToast] = useState<string | null>(null);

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
  // leaves the confirmation row and toasts, a refusal stays shown on the row
  // that asked for it, named by the hidden specialistId the form carries.
  const [failedDelete, setFailedDelete] = useState<{ id: string; error: string } | null>(null);
  async function handleDelete(_prev: SpecialistState, formData: FormData): Promise<SpecialistState> {
    const specialistId = String(formData.get("specialistId") ?? "");
    const state = await deleteSpecialist(_prev, formData);
    if (state.ok) {
      setConfirmId(null);
      setFailedDelete(null);
      showToast("Specialist deleted.");
    } else if (state.error) {
      setFailedDelete({ id: specialistId, error: state.error });
    }
    return state;
  }
  const [, deleteAction, deleting] = useActionState<SpecialistState, FormData>(handleDelete, {
    ok: false,
    error: null,
  });

  // A finished toggle closes the menu, toasts, and the badge follows the
  // re-render.
  async function handleToggle(_prev: SpecialistState, formData: FormData): Promise<SpecialistState> {
    const specialistId = String(formData.get("specialistId") ?? "");
    const state = await toggleSpecialist(_prev, formData);
    if (state.ok) {
      setMenuId(null);
      const specialist = specialists.find((item) => item.id === specialistId);
      showToast(specialist?.active ? "Specialist deactivated." : "Specialist activated.");
    }
    return state;
  }
  const [, toggleAction, toggling] = useActionState<SpecialistState, FormData>(handleToggle, {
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
    <div className="page">
      <div className="svc-frame">
        <div className="svc-head">
          <h1>Specialists</h1>
          <button
            type="button"
            className="btn-primary btn-small"
            onClick={() => setForm({ kind: "create" })}
          >
            New specialist
          </button>
        </div>
        <p className="svc-note">Changes are visible to customers immediately</p>

        {specialists.length === 0 ? (
          <div className="bookings-empty">
            <p>No specialists yet.</p>
          </div>
        ) : (
          <table className="svc-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Account</th>
                <th>Services</th>
                <th>Status</th>
                <th className="svc-actions-head">Actions</th>
              </tr>
            </thead>
            <tbody>
              {specialists.map((specialist) =>
                confirmId === specialist.id ? (
                  <tr key={specialist.id} className="svc-confirm-row">
                    <td colSpan={5}>
                      <div className="svc-confirm-box">
                        <span>Delete &ldquo;{specialist.fullName}&rdquo;?</span>
                        <form action={deleteAction}>
                          <input type="hidden" name="specialistId" value={specialist.id} />
                          <button
                            type="submit"
                            className="btn-danger btn-small"
                            disabled={deleting || toggling}
                          >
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
                        {failedDelete && failedDelete.id === specialist.id ? (
                          <p className="svc-confirm-error" role="alert">
                            {failedDelete.error}
                          </p>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr key={specialist.id}>
                    <td>
                      <span className="sp-namecell">
                        <span className="sp-avatar" aria-hidden="true">
                          {initials(specialist.fullName)}
                        </span>
                        <span>
                          <span className="sp-name">{specialist.fullName}</span>
                          {specialist.bio ? <span className="sp-bio">{specialist.bio}</span> : null}
                        </span>
                      </span>
                    </td>
                    <td className="sp-account">{specialist.accountEmail}</td>
                    <td>
                      {specialist.services.length === 0 ? (
                        <span className="sp-none">None</span>
                      ) : (
                        specialist.services.map((service) => (
                          <span key={service.id} className="sp-tag">
                            {service.name}
                          </span>
                        ))
                      )}
                    </td>
                    <td>
                      <span
                        className={`svc-badge ${
                          specialist.active ? "svc-badge-active" : "svc-badge-inactive"
                        }`}
                      >
                        {specialist.active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="svc-actions">
                      <span className="svc-kebab">
                        <button
                          type="button"
                          className="svc-kebab-btn"
                          aria-label={`Row actions for ${specialist.fullName}`}
                          aria-haspopup="menu"
                          aria-expanded={menuId === specialist.id}
                          onClick={() =>
                            setMenuId((current) => (current === specialist.id ? null : specialist.id))
                          }
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                            <circle cx="12" cy="5" r="1.8" />
                            <circle cx="12" cy="12" r="1.8" />
                            <circle cx="12" cy="19" r="1.8" />
                          </svg>
                        </button>
                        {menuId === specialist.id ? (
                          <span className="svc-kebab-menu" role="menu">
                            <button
                              type="button"
                              role="menuitem"
                              className="svc-kebab-item"
                              onClick={() => {
                                setMenuId(null);
                                setForm({ kind: "edit", specialist });
                              }}
                            >
                              Edit
                            </button>
                            <form action={toggleAction}>
                              <input type="hidden" name="specialistId" value={specialist.id} />
                              <button
                                type="submit"
                                role="menuitem"
                                className="svc-kebab-item"
                                disabled={toggling}
                              >
                                {specialist.active ? "Deactivate" : "Activate"}
                              </button>
                            </form>
                            <button
                              type="button"
                              role="menuitem"
                              className="svc-kebab-item"
                              onClick={() => {
                                setMenuId(null);
                                setForm({ kind: "manage", specialist });
                              }}
                            >
                              Manage services
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="svc-kebab-item svc-kebab-item-danger"
                              onClick={() => {
                                setMenuId(null);
                                setConfirmId(specialist.id);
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
      </div>

      {form ? (
        form.kind === "manage" ? (
          <ManageServicesModal
            key={form.specialist.id}
            specialist={form.specialist}
            services={services}
            onClose={() => setForm(null)}
            onSaved={showToast}
          />
        ) : (
          <SpecialistFormModal
            key={form.kind === "edit" ? form.specialist.id : "new"}
            specialist={form.kind === "edit" ? form.specialist : null}
            services={services}
            onClose={() => setForm(null)}
            onSaved={showToast}
          />
        )
      ) : null}

      {toast ? (
        <div className="svc-toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
