"use client";

// The administrator's Services screen (DEMO-5, with specialists since
// DEMO-6): the whole catalog in one table - name, description, duration,
// price, the specialists who offer each service, status - with the three-dot
// row menus (Edit, Deactivate/Activate, Manage specialists, Delete), the
// in-row two-step delete confirmation, and the create/edit modal. Every
// write goes through the service actions, which re-check the role
// server-side and revalidate the catalog screens, so a saved change shows up
// in this table and for customers at once.
import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import { deleteService, toggleService, type ServiceState } from "@/lib/services";
import { ServiceFormModal, type ServiceItem } from "./admin-service-form";
import { ServiceSpecialistsModal } from "./admin-service-specialists";

type FormMode = { kind: "create" } | { kind: "edit"; service: ServiceItem };

export function AdminServices({
  services,
  specialists,
}: {
  services: ServiceItem[];
  specialists: { id: string; name: string; active: boolean }[];
}) {
  const [menuId, setMenuId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [form, setForm] = useState<FormMode | null>(null);
  const [manageFor, setManageFor] = useState<ServiceItem | null>(null);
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
  // that asked for it, named by the hidden serviceId the form carries.
  const [failedDelete, setFailedDelete] = useState<{ id: string; error: string } | null>(null);
  async function handleDelete(_prev: ServiceState, formData: FormData): Promise<ServiceState> {
    const serviceId = String(formData.get("serviceId") ?? "");
    const state = await deleteService(_prev, formData);
    if (state.ok) {
      setConfirmId(null);
      setFailedDelete(null);
      showToast("Service deleted.");
    } else if (state.error) {
      setFailedDelete({ id: serviceId, error: state.error });
    }
    return state;
  }
  const [, deleteAction, deleting] = useActionState<ServiceState, FormData>(handleDelete, {
    ok: false,
    error: null,
  });

  // A finished toggle closes the menu; the badge follows the re-render.
  async function handleToggle(_prev: ServiceState, formData: FormData): Promise<ServiceState> {
    const state = await toggleService(_prev, formData);
    if (state.ok) setMenuId(null);
    return state;
  }
  const [, toggleAction, toggling] = useActionState<ServiceState, FormData>(handleToggle, {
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
          <h1>Services</h1>
          <button type="button" className="btn-primary btn-small" onClick={() => setForm({ kind: "create" })}>
            New service
          </button>
        </div>
        <p className="svc-note">Changes are visible to customers immediately</p>

        {services.length === 0 ? (
          <div className="bookings-empty">
            <p>No services yet.</p>
          </div>
        ) : (
          <table className="svc-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Description</th>
                <th>Duration</th>
                <th>Price</th>
                <th>Status</th>
                <th>Specialists</th>
                <th className="svc-actions-head">Actions</th>
              </tr>
            </thead>
            <tbody>
              {services.map((service) =>
                confirmId === service.id ? (
                  <tr key={service.id} className="svc-confirm-row">
                    <td colSpan={7}>
                      <div className="svc-confirm-box">
                        <span>Delete &ldquo;{service.name}&rdquo;?</span>
                        <form action={deleteAction}>
                          <input type="hidden" name="serviceId" value={service.id} />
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
                        {failedDelete?.id === service.id ? (
                          <p className="svc-confirm-error" role="alert">
                            {failedDelete.error}
                          </p>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr key={service.id}>
                    <td className="svc-name">{service.name}</td>
                    <td className="svc-desc">{service.description || "–"}</td>
                    <td>{service.durationMinutes} min</td>
                    <td>{(service.priceCents / 100).toFixed(2)}</td>
                    <td>
                      <span
                        className={`svc-badge ${
                          service.active ? "svc-badge-active" : "svc-badge-inactive"
                        }`}
                      >
                        {service.active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td>
                      {service.specialists.length > 0 ? (
                        service.specialists.map((specialist) => (
                          <span key={specialist.id} className="sp-tag">
                            {specialist.name}
                          </span>
                        ))
                      ) : (
                        <span className="sp-none">None</span>
                      )}
                    </td>
                    <td className="svc-actions">
                      <span className="svc-kebab">
                        <button
                          type="button"
                          className="svc-kebab-btn"
                          aria-label={`Row actions for ${service.name}`}
                          aria-haspopup="menu"
                          aria-expanded={menuId === service.id}
                          onClick={() => setMenuId((current) => (current === service.id ? null : service.id))}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                            <circle cx="12" cy="5" r="1.8" />
                            <circle cx="12" cy="12" r="1.8" />
                            <circle cx="12" cy="19" r="1.8" />
                          </svg>
                        </button>
                        {menuId === service.id ? (
                          <span className="svc-kebab-menu" role="menu">
                            <button
                              type="button"
                              role="menuitem"
                              className="svc-kebab-item"
                              onClick={() => {
                                setMenuId(null);
                                setForm({ kind: "edit", service });
                              }}
                            >
                              Edit
                            </button>
                            <form action={toggleAction}>
                              <input type="hidden" name="serviceId" value={service.id} />
                              <button
                                type="submit"
                                role="menuitem"
                                className="svc-kebab-item"
                                disabled={toggling}
                              >
                                {service.active ? "Deactivate" : "Activate"}
                              </button>
                            </form>
                            <button
                              type="button"
                              role="menuitem"
                              className="svc-kebab-item"
                              onClick={() => {
                                setMenuId(null);
                                setManageFor(service);
                              }}
                            >
                              Manage specialists
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="svc-kebab-item svc-kebab-item-danger"
                              onClick={() => {
                                setMenuId(null);
                                setConfirmId(service.id);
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
        <ServiceFormModal
          key={form.kind === "edit" ? form.service.id : "new"}
          service={form.kind === "edit" ? form.service : null}
          onClose={() => setForm(null)}
          onSaved={showToast}
        />
      ) : null}

      {manageFor ? (
        <ServiceSpecialistsModal
          service={manageFor}
          specialists={specialists}
          onClose={() => setManageFor(null)}
          onSaved={showToast}
        />
      ) : null}

      {toast ? (
        <div className="svc-toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
