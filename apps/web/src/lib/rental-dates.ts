// CAMP-444 (444/12, 444/13): the date range in the rental picker.
//
// 🔴 DATES ARE KEPT, NOT SEARCHED. We hold no availability, so a date
// range filters nothing. It is validated, shown back to the reader, and
// kept in the URL (`from`, `to`) for the day a partner connection can use
// it. Outbound company links carry dates ONLY where a company's link
// format in our data supports them; today each one is a plain homepage
// (`website`), so none does (see `companyHref`).

export interface DateRange {
  from: string | null;
  to: string | null;
  /** Reader-facing reason the range is unusable, or null. */
  error: string | null;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar day in `YYYY-MM-DD` form, else null. */
export function validDay(value: string | null | undefined): string | null {
  const m = DAY.exec(value ?? "");
  if (!m) return null;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
    ? (value as string)
    : null;
}

export function checkRange(
  fromRaw: string | null | undefined,
  toRaw: string | null | undefined,
): DateRange {
  const from = validDay(fromRaw);
  const to = validDay(toRaw);
  if (fromRaw && !from) {
    return { from: null, to, error: "The pick-up date is not a valid date." };
  }
  if (toRaw && !to) {
    return { from, to: null, error: "The return date is not a valid date." };
  }
  if (from && to && to <= from) {
    return { from, to, error: "The return date must be after the pick-up date." };
  }
  return { from, to, error: null };
}

export function rangeFromQuery(search: string): DateRange {
  const q = new URLSearchParams(search);
  return checkRange(q.get("from"), q.get("to"));
}

/**
 * The link to a company's own site. Dates are appended only for a company
 * whose date format we hold; none is held, so this is the plain website.
 */
export function companyHref(website: string | null): string | null {
  return website;
}
