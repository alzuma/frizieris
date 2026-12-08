// The month calendar of the booking wizard's time step (DEMO-4). It shows the
// window the availability engine returned - from today through one month
// ahead - with days that have slots selectable, days without disabled, and
// holidays marked. It is purely presentational: the parent owns the selected
// date and the slots, and the engine already applied every availability rule.
import { useState } from "react";
import type { Availability } from "@/lib/availability";
import { monthLabel } from "@/lib/format";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function keyOf(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function monthOf(key: string): { y: number; m: number } {
  const [y, m] = key.split("-").map(Number);
  return { y, m };
}

export function AvailabilityCalendar({
  avail,
  selectedDate,
  onSelectDate,
}: {
  avail: Availability;
  selectedDate: string | null;
  onSelectDate: (date: string) => void;
}) {
  // The visible month; it starts on the window's first month and can move to
  // the next while the window spans two months.
  const [view, setView] = useState(() => monthOf(avail.from));
  const firstMonth = monthOf(avail.from);
  const lastMonth = monthOf(avail.to);

  const canPrev = view.y > firstMonth.y || (view.y === firstMonth.y && view.m > firstMonth.m);
  const canNext = view.y < lastMonth.y || (view.y === lastMonth.y && view.m < lastMonth.m);

  const shiftMonth = (delta: number) => {
    const y = view.y + Math.floor((view.m - 1 + delta) / 12);
    const m = ((view.m - 1 + delta) % 12 + 12) % 12 + 1;
    setView({ y, m });
  };

  const firstWeekday = new Date(Date.UTC(view.y, view.m - 1, 1)).getUTCDay(); // 0 = Sunday
  const leading = (firstWeekday + 6) % 7; // Monday-first offset
  const daysInMonth = new Date(Date.UTC(view.y, view.m, 0)).getUTCDate();
  const cells: (number | null)[] = [...Array(leading).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];

  return (
    <div className="cal">
      <div className="cal-head">
        <button
          type="button"
          className="cal-nav"
          aria-label="Previous month"
          disabled={!canPrev}
          onClick={() => shiftMonth(-1)}
        >
          &#8249;
        </button>
        <span className="cal-title">{monthLabel(view.y, view.m)}</span>
        <button
          type="button"
          className="cal-nav"
          aria-label="Next month"
          disabled={!canNext}
          onClick={() => shiftMonth(1)}
        >
          &#8250;
        </button>
      </div>

      <div className="cal-week" aria-hidden="true">
        {WEEKDAYS.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>

      <div className="cal-grid">
        {cells.map((d, i) => {
          if (d === null) return <span key={`blank-${i}`} className="cal-cell cal-blank" aria-hidden="true" />;
          const key = keyOf(view.y, view.m, d);
          const inWindow = key >= avail.from && key <= avail.to;
          const holiday = avail.holidays.includes(key);
          const hasSlots = inWindow && !holiday && (avail.days[key]?.length ?? 0) > 0;
          const selected = key === selectedDate;

          let state = "cal-cell";
          if (!inWindow) state += " cal-out";
          else if (holiday) state += " cal-holiday";
          else if (!hasSlots) state += " cal-off";
          if (selected) state += " cal-selected";

          if (hasSlots) {
            return (
              <button
                type="button"
                key={key}
                className={state}
                aria-pressed={selected}
                onClick={() => onSelectDate(key)}
              >
                <span className="cal-day">{d}</span>
                <span className="cal-mark" aria-hidden="true" />
              </button>
            );
          }
          return (
            <span key={key} className={state} aria-hidden="true">
              <span className="cal-day">{d}</span>
            </span>
          );
        })}
      </div>

      <div className="cal-legend">
        <span><i className="legend-dot legend-open" /> Available</span>
        <span><i className="legend-dot legend-off" /> No time</span>
        <span><i className="legend-dot legend-holiday" /> Holiday</span>
      </div>
    </div>
  );
}
