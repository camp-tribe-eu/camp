// CAMP-444 (444/21, 444/29): one page per camper MODEL, built from the
// fleet rows the rental companies publish on their own sites and that we
// store (`rental_provider_vehicles`).
//
// 🔴 ONLY WHAT WE HOLD. A model has a name, berths, belted seats, length,
// a type the company stated, and the date and page we read it from. It has
// no price and no availability, and nothing here may add one.

import { apiFetch } from "./api";
import {
  listProviders,
  type Provider,
  type ProviderPage,
  type VehicleRow,
} from "./rental-providers";

export interface CamperModel {
  providerSlug: string;
  providerName: string;
  providerHome: string;
  website: string | null;
  countries: string[];
  vehicle: VehicleRow;
}

export const modelPath = (provider: string, model: string) =>
  `/camper-rental/campers/${provider}/${model}`;

/** Specs we hold, in reading order; a missing value is left out. */
export function heldSpecs(v: VehicleRow): Array<{ label: string; value: string }> {
  const out: Array<{ label: string; value: string }> = [];
  if (v.berths !== null) out.push({ label: "Berths", value: String(v.berths) });
  if (v.belted_seats !== null)
    out.push({ label: "Belted seats", value: String(v.belted_seats) });
  if (v.length_cm !== null)
    out.push({ label: "Length", value: `${(v.length_cm / 100).toFixed(2)} m` });
  return out;
}

export function modelsOf(page: ProviderPage, p: Provider | undefined): CamperModel[] {
  return page.vehicles.map((vehicle) => ({
    providerSlug: page.slug,
    providerName: page.name,
    providerHome: page.homeCountry,
    website: page.website,
    countries: p?.countries ?? [page.homeCountry],
    vehicle,
  }));
}

let cached: Promise<CamperModel[]> | null = null;

/** One fetch per build process: every model page asks for the same list. */
export function listModels(): Promise<CamperModel[]> {
  cached ??= fetchModels();
  return cached;
}

async function fetchModels(): Promise<CamperModel[]> {
  // TODO(CAMP-534, PR #666): list and page fetches must go through the
  // consent filter (`mayShowProvider`) once that lands on main.
  const providers = await listProviders();
  const pages = await Promise.all(
    providers.map(async (p) => {
      const res = await apiFetch(
        `/rental/providers/${encodeURIComponent(p.slug)}`,
        { next: { revalidate: 86_400 } },
      );
      return res.ok ? modelsOf((await res.json()) as ProviderPage, p) : [];
    }),
  );
  return pages.flat();
}

/** Models matching the picker's type; `null` type keeps all. */
export function modelsForType(
  all: readonly CamperModel[],
  typeSlug: string | null,
): CamperModel[] {
  return typeSlug
    ? all.filter((m) => m.vehicle.camper_type_slug === typeSlug)
    : [...all];
}

/** Provider slugs → countries, grouped for the results list. */
export function groupByCountry<T extends { countries: string[] }>(
  rows: readonly T[],
  country: string | null,
): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    for (const c of r.countries) {
      if (country && c !== country) continue;
      out.set(c, [...(out.get(c) ?? []), r]);
    }
  }
  return out;
}
