"use client";

// The customer picker of the new-booking and edit-booking modal (DEMO-8):
// a search box over the customer directory, answered through the guarded
// P2 server read on every keystroke, the "+ New customer" option that
// switches to the quick creation's name, phone and email fields, and the
// "no matches" hint. The picker owns only the searching and the
// quick-creation fields; what was chosen is reported up, so the save
// button and the validation stay with the form.
import { useEffect, useRef, useState } from "react";
import { searchCustomers, type CustomerMatch } from "@/lib/admin-bookings";

export type CustomerChoice =
  | { mode: "existing"; customer: CustomerMatch | null }
  | { mode: "new"; name: string; email: string; phone: string };

type Props = {
  value: CustomerChoice;
  onChange: (value: CustomerChoice) => void;
  // The form's refusals, shown under the relevant field; both also focus
  // their field, the spec's refocus for the blank quick-create name.
  error?: string;
  nameError?: string;
};

export function BookingCustomerPicker({ value, onChange, error, nameError }: Props) {
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<CustomerMatch[]>([]);
  const [comboOpen, setComboOpen] = useState(false);
  const comboRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const searchSeq = useRef(0);

  // A late answer to an earlier keystroke is dropped.
  async function runSearch(term: string) {
    const seq = ++searchSeq.current;
    const found = await searchCustomers(term);
    if (seq === searchSeq.current) setMatches(found);
  }

  useEffect(() => {
    if (nameError) requestAnimationFrame(() => nameRef.current?.focus());
  }, [nameError]);
  useEffect(() => {
    if (error) requestAnimationFrame(() => comboRef.current?.focus());
  }, [error]);

  if (value.mode === "new") {
    return (
      <div className="bk-nc">
        <p className="bk-nc-hint">New customer. It is added to the customer list when the booking is saved.</p>
        <div className="bk-nc-row">
          <div className="bk-nc-cell">
            <input
              id="bk-new-name"
              ref={nameRef}
              value={value.name}
              placeholder="Full name"
              autoComplete="off"
              onChange={(event) =>
                onChange({ mode: "new", name: event.target.value, email: value.email, phone: value.phone })
              }
            />
            {nameError ? <p className="field-error">{nameError}</p> : null}
          </div>
          <div className="bk-nc-cell">
            <input
              id="bk-new-phone"
              value={value.phone}
              placeholder="Phone"
              autoComplete="off"
              onChange={(event) =>
                onChange({ mode: "new", name: value.name, email: value.email, phone: event.target.value })
              }
            />
          </div>
        </div>
        <input
          id="bk-new-email"
          value={value.email}
          placeholder="Email"
          type="email"
          autoComplete="off"
          className="bk-nc-email"
          onChange={(event) =>
            onChange({ mode: "new", name: value.name, email: event.target.value, phone: value.phone })
          }
        />
        <button
          type="button"
          className="bk-back"
          onClick={() => {
            setQuery("");
            setMatches([]);
            setComboOpen(false);
            onChange({ mode: "existing", customer: null });
          }}
        >
          Search an existing customer
        </button>
      </div>
    );
  }

  const selected = value.customer;
  return (
    <div className="bk-combo">
      <input
        id="bk-customer"
        ref={comboRef}
        value={selected ? selected.fullName : query}
        placeholder="Search customers"
        autoComplete="off"
        onChange={(event) => {
          setQuery(event.target.value);
          setComboOpen(true);
          onChange({ mode: "existing", customer: null });
          void runSearch(event.target.value);
        }}
        onFocus={() => {
          setComboOpen(true);
          if (matches.length === 0) void runSearch(query);
        }}
      />
      {comboOpen && selected === null ? (
        <div className="bk-combo-list">
          <button
            type="button"
            className="bk-ci bk-ci-new"
            onClick={() => {
              setComboOpen(false);
              onChange({ mode: "new", name: "", email: "", phone: "" });
              requestAnimationFrame(() => nameRef.current?.focus());
            }}
          >
            + New customer
          </button>
          {matches.map((match) => (
            <button
              key={match.id}
              type="button"
              className="bk-ci"
              onClick={() => {
                setQuery("");
                setMatches([]);
                setComboOpen(false);
                onChange({ mode: "existing", customer: match });
              }}
            >
              {match.fullName}
              {match.phone ? <small>{match.phone}</small> : null}
            </button>
          ))}
          {matches.length === 0 ? (
            <span className="bk-ci bk-ci-hint">No matches. Create a new customer.</span>
          ) : null}
        </div>
      ) : null}
      {error ? <p className="field-error">{error}</p> : null}
    </div>
  );
}
