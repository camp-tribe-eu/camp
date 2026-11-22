import { Flag } from "./flag";
import CamperModelCard from "./camper-model-card";
import PartnerPlaceholder from "./partner-placeholder";
import { countryName } from "@/lib/api";
import type { DateRange } from "@/lib/rental-dates";
import {
  groupByCountry,
  modelsForType,
  type CamperModel,
} from "@/lib/rental-models";
import type { CamperType, CatalogueFilters, Provider } from "@/lib/rental-providers";
import { camperTypeName } from "@/lib/rental-providers";

// CAMP-444 (444/12, 444/13, 444/15): what the picker's choices lead to.
//
// 🔴 A LIST GROUPED BY COUNTRY, NOT A MAP. We hold the countries a company
// gives out vehicles in, not depot addresses or coordinates, so there is
// nothing to put on a map. The map component of the site draws campsite
// regions and would show points we do not have. When depot data arrives
// with a partner connection, this list is what the map replaces.
export default function RentalResults({
  shown,
  models,
  filters,
  types,
  dates,
}: {
  shown: readonly Provider[];
  models: readonly CamperModel[];
  filters: CatalogueFilters;
  types: readonly CamperType[];
  dates: DateRange;
}) {
  const slugs = new Set(shown.map((p) => p.slug));
  const matching = modelsForType(
    models.filter((m) => slugs.has(m.providerSlug)),
    filters.camperType,
  );
  const byCountry = groupByCountry(shown, filters.country);
  return (
    <section className="mt-10" data-testid="rental-results" aria-labelledby="results-h">
      <h2 id="results-h" className="text-xl text-heading">
        Models{filters.camperType ? `: ${camperTypeName([...types], filters.camperType).toLowerCase()}` : ""}
      </h2>

      {dates.error ? (
        <p role="alert" className="mt-2 text-sm font-semibold text-heading" data-testid="results-dates-error">
          {dates.error}
        </p>
      ) : dates.from || dates.to ? (
        <p className="mt-2 text-sm text-ink-2" data-testid="results-dates">
          Dates kept: {dates.from ?? "?"} to {dates.to ?? "?"}. They filter
          nothing yet and are not passed to the companies.
        </p>
      ) : null}

      <div className="mt-3"><PartnerPlaceholder /></div>

      {matching.length === 0 ? (
        <p className="mt-4" data-testid="results-none">
          No model we hold matches these choices.
        </p>
      ) : (
        <ul className="mt-4 grid gap-3 md:grid-cols-2" data-testid="model-cards">
          {matching.map((m) => (
            <CamperModelCard key={`${m.providerSlug}/${m.vehicle.slug}`} m={m} />
          ))}
        </ul>
      )}

      <h2 className="mt-10 text-xl text-heading">Where the companies give out vehicles</h2>
      <p className="mt-1 text-sm text-ink-2">
        Countries only. Depot addresses are not held yet.
      </p>
      <div className="mt-3 grid gap-4 md:grid-cols-2" data-testid="results-by-country">
        {[...byCountry.entries()]
          .sort((a, b) => countryName(a[0]).localeCompare(countryName(b[0])))
          .map(([code, rows]) => (
            <div key={code} data-country={code} className="rounded-card border border-line-2 bg-surface p-4 text-sm">
              <h3 className="flex items-center gap-2 text-base font-semibold text-heading">
                <Flag code={code} /> {countryName(code)}
              </h3>
              <p className="mt-1 text-ink-2">
                {rows.map((p) => p.name).join(", ")}
              </p>
            </div>
          ))}
      </div>
    </section>
  );
}
