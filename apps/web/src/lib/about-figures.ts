import { getCountries, getSummary } from './api';
import { memberStateCount, printable } from './campsite-count';
import { getRoutes } from './routes';
import { SOURCES } from './sources';

// CAMP-445/6 — the figures strip of /about.
//
// 🔴 EVERY NUMBER COMES FROM THE SAME PLACE THE REST OF THE SITE READS IT:
// campsites from `/spots/summary` (through `printable`), countries from the
// member states the country list names (`memberStateCount`, as /search),
// routes from `getRoutes()`, data sources from the `SOURCES` registry.
// A figure that is not available is LEFT OUT, never printed as 0.

export interface AboutFigure {
  key: 'campsites' | 'countries' | 'routes' | 'sources';
  label: string;
  value: number;
}

export function buildAboutFigures(input: {
  campsites: unknown;
  countryCodes: readonly string[];
  routes: number;
  sources: number;
}): AboutFigure[] {
  const out: AboutFigure[] = [];
  const spots = printable(input.campsites);
  if (spots !== null) out.push({ key: 'campsites', label: 'Campsites', value: spots });
  const countries = printable(memberStateCount(input.countryCodes));
  if (countries !== null) out.push({ key: 'countries', label: 'Countries', value: countries });
  const routes = printable(input.routes);
  if (routes !== null) out.push({ key: 'routes', label: 'Routes', value: routes });
  const sources = printable(input.sources);
  if (sources !== null) out.push({ key: 'sources', label: 'Data sources', value: sources });
  return out;
}

export async function aboutFigures(): Promise<AboutFigure[]> {
  const [summary, countries, routes] = await Promise.all([
    getSummary(),
    getCountries(),
    // 🔴 getRoutes() throws when its API is down (right for /routes). One
    // figure missing must not cost the whole /about page: leave it out.
    getRoutes().catch(() => null),
  ]);
  return buildAboutFigures({
    campsites: summary.spots,
    countryCodes: countries.map((c) => c.country),
    routes: routes?.length ?? 0,
    sources: Object.keys(SOURCES).length,
  });
}
