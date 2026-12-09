"use client";

// The shared modal shell of the working-hours screen: the dimmed overlay,
// the centered white card with a header and a close x. The form itself -
// its fields and its Cancel / Save footer - is rendered inside by the
// caller, so a save is always a submit of the visible form. A close is
// without saving: the Cancel button, the x, a click on the dimmed area or
// the Escape key, the same exits the sibling modals have.
import { useEffect, type ReactNode } from "react";

type Props = {
  title: string;
  onClose: () => void;
  children: ReactNode;
};

export function WorkingHoursModal({ title, onClose, children }: Props) {
  // The Escape key closes without saving, wherever the focus is.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="svc-modal-overlay"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="svc-modal-card" role="dialog" aria-modal="true" aria-label={title}>
        <header className="svc-modal-head">
          <h2>{title}</h2>
          <button type="button" className="svc-modal-x" onClick={onClose} aria-label="Close">
            &#215;
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}
