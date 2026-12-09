"use client";

// The weekly working hours section of the Working hours screen (DEMO-7):
// the seven days, Monday through Sunday, each with a works checkbox and a
// from and a to time, saved as the whole week in one step. The fields are
// checked here before any write, the way the server checks them - the
// server's check is the enforcement point, this one is what the
// administrator sees first, under the invalid field, with the typed values
// kept. A save re-renders the table with the stored week.
import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import { saveWorkingWeek, type WorkingHoursState } from "@/lib/working-hours";

export type WeekDay = {
  dayOfWeek: number;
  works: boolean;
  from: string;
  to: string;
};

// Display order Monday through Sunday, keyed by the table's day_of_week
// (0 = Sunday through 6 = Saturday), the order the availability engine
// reads.
const DAYS: { dayOfWeek: number; label: string }[] = [
  { dayOfWeek: 1, label: "Monday" },
  { dayOfWeek: 2, label: "Tuesday" },
  { dayOfWeek: 3, label: "Wednesday" },
  { dayOfWeek: 4, label: "Thursday" },
  { dayOfWeek: 5, label: "Friday" },
  { dayOfWeek: 6, label: "Saturday" },
  { dayOfWeek: 0, label: "Sunday" },
];

const FIELD_ERRORS = {
  times: "Every working day needs both a from and a to time.",
  inverted: "The from time must be before the to time.",
};

type DayErrors = Partial<Record<number, { from?: string; to?: string }>>;

export function WorkingHoursWeek({ specialistId, week }: { specialistId: string; week: WeekDay[] }) {
  // The day's values are state, not default values: a save round-trip
  // re-renders the table from the server's week, and the typed values must
  // survive it, whether the save was accepted or refused. Switching the
  // specialist remounts the section, which re-initializes the drafts.
  const [drafts, setDrafts] = useState<Record<number, { works: boolean; from: string; to: string }>>(() => {
    const initial: Record<number, { works: boolean; from: string; to: string }> = {};
    for (const day of week) initial[day.dayOfWeek] = { works: day.works, from: day.from, to: day.to };
    return initial;
  });
  const [fieldErrors, setFieldErrors] = useState<DayErrors>({});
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

  // The save's outcome is handled in the action's own callback: on success
  // the table remounts from the saved drafts and the confirmation goes to
  // the toast, on a refusal the error renders above the table and the
  // entered values stay.
  //
  // The remount matters, not just cosmetically: after a save, Next first
  // applies the pre-revalidation render of this page - whose server
  // checkboxes still carry the old checked state - and only afterwards the
  // revalidated one. React keeps the same input node through that, and it
  // does not re-write a controlled `checked` it sees as unchanged, so the
  // stale tick can visibly pop back until some unrelated re-render fixes
  // the DOM. A fresh key on the form rebuilds the inputs from the drafts
  // the moment the save is confirmed, where the DOM and the state agree.
  const [savedWeek, setSavedWeek] = useState(0);
  async function handleSave(_prev: WorkingHoursState, formData: FormData): Promise<WorkingHoursState> {
    const state = await saveWorkingWeek(_prev, formData);
    if (state.ok) {
      setFieldErrors({});
      setSavedWeek((n) => n + 1);
      showToast("Week saved.");
    }
    return state;
  }
  const [state, formAction, pending] = useActionState<WorkingHoursState, FormData>(handleSave, {
    ok: false,
    error: null,
  });

  function validate(event: React.FormEvent<HTMLFormElement>) {
    const data = new FormData(event.currentTarget);
    const errors: DayErrors = {};

    for (const { dayOfWeek } of DAYS) {
      const works = data.get(`works-${dayOfWeek}`) === "on";
      if (!works) continue;
      const from = String(data.get(`from-${dayOfWeek}`) ?? "").trim();
      const to = String(data.get(`to-${dayOfWeek}`) ?? "").trim();
      if (!from || !to) {
        errors[dayOfWeek] = { [from ? "to" : "from"]: FIELD_ERRORS.times };
        continue;
      }
      const fromMinutes = timeToMinutes(from);
      const toMinutes = timeToMinutes(to);
      if (fromMinutes === null || toMinutes === null || fromMinutes >= toMinutes) {
        errors[dayOfWeek] = { to: FIELD_ERRORS.inverted };
      }
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) event.preventDefault();
  }

  return (
    <section className="wh-section">
      <h2 className="wh-h2">Weekly working hours</h2>
      <form key={savedWeek} action={formAction} onSubmit={validate} noValidate>
        <input type="hidden" name="specialistId" value={specialistId} />
        {state.error ? (
          <div className="alert alert-error" role="alert">
            {state.error}
          </div>
        ) : null}
        <table className="svc-table wh-table">
          <thead>
            <tr>
              <th>Day</th>
              <th className="wh-works-col">Works</th>
              <th>From</th>
              <th>To</th>
            </tr>
          </thead>
          <tbody>
            {DAYS.map(({ dayOfWeek, label }) => {
              const draft = drafts[dayOfWeek];
              const errors = fieldErrors[dayOfWeek] ?? {};
              return (
                <tr key={dayOfWeek}>
                  <td className="svc-name">{label}</td>
                  <td className="wh-works-col">
                    <input
                      type="checkbox"
                      name={`works-${dayOfWeek}`}
                      checked={draft.works}
                      aria-label={`${label}: works`}
                      onChange={(event) =>
                        setDrafts((current) => ({
                          ...current,
                          [dayOfWeek]: { ...current[dayOfWeek], works: event.target.checked },
                        }))
                      }
                    />
                  </td>
                  <td>
                    <input
                      type="time"
                      name={`from-${dayOfWeek}`}
                      value={draft.from}
                      aria-label={`${label} from`}
                      onChange={(event) => {
                        setDrafts((current) => ({
                          ...current,
                          [dayOfWeek]: { ...current[dayOfWeek], from: event.target.value },
                        }));
                        setFieldErrors((current) => {
                          if (!current[dayOfWeek]) return current;
                          const next = { ...current };
                          delete next[dayOfWeek];
                          return next;
                        });
                      }}
                    />
                    {errors.from ? <p className="field-error">{errors.from}</p> : null}
                  </td>
                  <td>
                    <input
                      type="time"
                      name={`to-${dayOfWeek}`}
                      value={draft.to}
                      aria-label={`${label} to`}
                      onChange={(event) => {
                        setDrafts((current) => ({
                          ...current,
                          [dayOfWeek]: { ...current[dayOfWeek], to: event.target.value },
                        }));
                        setFieldErrors((current) => {
                          if (!current[dayOfWeek]) return current;
                          const next = { ...current };
                          delete next[dayOfWeek];
                          return next;
                        });
                      }}
                    />
                    {errors.to ? <p className="field-error">{errors.to}</p> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <footer className="wh-week-foot">
          <button type="submit" className={`btn-primary btn-small${pending ? " loading" : ""}`} disabled={pending}>
            <span className="btn-label">Save week</span>
            {pending ? (
              <span className="btn-loading">
                <span className="spinner" aria-hidden="true" />
                Saving
              </span>
            ) : null}
          </button>
        </footer>
      </form>

      {toast ? (
        <div className="svc-toast" role="status">
          {toast}
        </div>
      ) : null}
    </section>
  );
}

// "HH:MM" -> minutes from midnight, or null when malformed.
function timeToMinutes(value: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}
