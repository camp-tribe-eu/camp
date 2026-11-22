// CAMP-444 (444/21, 444/29): one page per camper MODEL, built from the
// fleet rows the rental companies publish on their own sites and that we
// store (`rental_provider_vehicles`).
//
// 🔴 ONLY WHAT WE HOLD. A model has a name, berths, belted seats, length,
// a type the company stated, and the date and page we read it from. It has
// no price and no availability, and nothing here may add one.

import { apiFetch } from "./api";
import { SITE_MODE, type SiteMode } from "./environment";
import type { Provider, ProviderPage, VehicleRow } from "./rental-providers";
import { isUnpublishedCountry } from "./unpublished-countries";

export interface CamperModel {
  providerSlug: string;
  providerName: string;
  providerHome: string;
  website: string | null;
  /** Countries served, Cyprus and other unpublished ones already removed. */
  countries: string[];
  /** The company page the facts were read from, and the day. */
  sourceUrl: string | null;
  sourceCheckedOn: string | null;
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

/** Country codes a reader may see: the owner does not show Cyprus. */
export const publishedCountries = (codes: readonly string[]): string[] =>
  codes.filter((c) => !isUnpublishedCountry(c));

/**
 * Whether a company's models may be shown. Closed site: all (test view).
 * Public site: only with a recorded consent date. The API on main does not
 * send `consentAt` yet, and a missing field means NOT consented.
 * TODO(CAMP-534, PR #666): replace with `mayShowProvider` once it is on main.
 */
export function consented(
  p: { consentAt?: string | null },
  mode: SiteMode = SITE_MODE,
): boolean {
  if (mode !== "public") return true;
  return typeof p.consentAt === "string" && p.consentAt.trim() !== "";
}

export function modelsOf(
  page: ProviderPage,
  p: Provider | undefined,
): CamperModel[] {
  return page.vehicles.map((vehicle) => ({
    providerSlug: page.slug,
    providerName: page.name,
    providerHome: page.homeCountry,
    website: page.website,
    countries: publishedCountries(p?.countries ?? [page.homeCountry]),
    sourceUrl: page.sourceUrl,
    sourceCheckedOn: page.sourceCheckedOn,
    vehicle,
  }));
}

const cache = new Map<SiteMode, Promise<CamperModel[]>>();

/**
 * One fetch per build process, but only a SUCCESS is kept. A failed or
 * non-200 answer throws (so ISR keeps the page it already has) and is
 * forgotten, so the next call asks again.
 */
export function listModels(mode: SiteMode = SITE_MODE): Promise<CamperModel[]> {
  let p = cache.get(mode);
  if (!p) {
    p = fetchModels(mode);
    cache.set(mode, p);
    p.catch(() => cache.delete(mode));
  }
  return p;
}

async function fetchModels(mode: SiteMode): Promise<CamperModel[]> {
  const res = await apiFetch("/rental/providers", {
    next: { revalidate: 86_400 },
  });
  if (!res.ok) throw new Error(`GET /rental/providers → ${res.status}`);
  const all = ((await res.json()) as Array<Provider & { consentAt?: string | null }>)
    .filter((p) => consented(p, mode));
  const pages = await Promise.all(
    all.map(async (p) => {
      const r = await apiFetch(`/rental/providers/${encodeURIComponent(p.slug)}`, {
        next: { revalidate: 86_400 },
      });
      if (!r.ok) throw new Error(`GET /rental/providers/${p.slug} → ${r.status}`);
      return modelsOf((await r.json()) as ProviderPage, p);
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
    for (const c of publishedCountries(r.countries)) {
      if (country && c !== country) continue;
      out.set(c, [...(out.get(c) ?? []), r]);
    }
  }
  return out;
}
