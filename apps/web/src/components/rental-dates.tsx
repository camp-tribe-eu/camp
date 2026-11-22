"use client";

import { useEffect, useRef } from "react";
import { bindDateRange, checkRange } from "@/lib/rental-dates";

// CAMP-444 (444/13): native date pair. Works without script as a plain GET
// form; with script `bindDateRange` blocks a return date that is not after
// pick-up and says why.
export default function RentalDates() {
  const root = useRef<HTMLFieldSetElement>(null);
  useEffect(
    () => (root.current ? bindDateRange(root.current, checkRange) : undefined),
    [],
  );
  return (
    <fieldset ref={root} className="ct-pick__types" data-testid="picker-dates">
      <legend className="ct-pick__legend">Dates (kept for later, not searched yet)</legend>
      <div className="mt-1.5 grid grid-cols-2 gap-2">
        <label className="ct-pick__field">
          Pick-up
          <input type="date" name="from" className="ct-pick__select" data-testid="picker-from" />
        </label>
        <label className="ct-pick__field">
          Return
          <input type="date" name="to" className="ct-pick__select" data-testid="picker-to" />
        </label>
      </div>
      <p
        role="alert"
        hidden
        data-role="dates-error"
        data-testid="picker-dates-error"
        className="mt-1.5 text-sm font-semibold text-heading"
      />
    </fieldset>
  );
}
