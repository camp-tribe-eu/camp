"use client";

import { useState } from "react";
import { checkRange } from "@/lib/rental-dates";

// CAMP-444 (444/13): native date pair. Works without script as a plain GET
// form; with script it blocks a return date that is not after pick-up.
export default function RentalDates() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { error } = checkRange(from, to);
  return (
    <fieldset className="ct-pick__types" data-testid="picker-dates">
      <legend className="ct-pick__legend">Dates (kept for later, not searched yet)</legend>
      <div className="mt-1.5 grid grid-cols-2 gap-2">
        <label className="ct-pick__field">
          Pick-up
          <input
            type="date"
            name="from"
            className="ct-pick__select"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            aria-invalid={error ? true : undefined}
            data-testid="picker-from"
          />
        </label>
        <label className="ct-pick__field">
          Return
          <input
            type="date"
            name="to"
            className="ct-pick__select"
            value={to}
            min={from || undefined}
            onChange={(e) => setTo(e.target.value)}
            aria-invalid={error ? true : undefined}
            ref={(el) => el?.setCustomValidity(error ?? "")}
            data-testid="picker-to"
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="mt-1.5 text-sm font-semibold text-heading" data-testid="picker-dates-error">
          {error}
        </p>
      )}
    </fieldset>
  );
}
