import { expect, test } from "@playwright/test";

import ProviderCatalogue from "@/components/provider-catalogue";
import { NEUTRAL_SERVICES, ServiceIcon, SortIcon, hasOwnServiceIcon } from "@/components/service-icons";
import {
  FEATURED_COUNT,
  SORT_KEYS,
  featuredByDepots,
  type Provider,
} from "@/lib/rental-providers";
import { readFileSync } from "node:fs";
import { renderClient, renderComponent } from "./render-component";
import { visibleText } from "./rendered-text";

// CAMP-444/10, /20, /31 — значки послуг і сортування, рядок «Most depots».
// Усе читається з ВІДДАНОЇ розмітки каталогу.

// Двадцять кодів із сіду (`providers.seed.json`) — те, що справді
// трапляється у фільтрі «Must offer».
const SEED_CODES = [
  ...new Set(
    [...readFileSync("../api/src/rental/providers.seed.json", "utf8").matchAll(/"code":\s*"([a-z_]+)"/g)].map((m) => m[1]),
  ),
].sort();

const P = (slug: string, depots: number | null, codes: string[] = []): Provider => ({
  slug,
  name: slug.toUpperCase(),
  homeCountry: "DE",
  website: null,
  declaredDepotCount: depots,
  declaredFleetSize: null,
  foundedYear: null,
  serviceCount: codes.length,
  vehicleCount: 0,
  reviewProfiles: [],
  serviceCodes: codes,
  countries: ["DE"],
  camperTypeSlugs: [],
  untypedVehicleCount: 0,
});

const glyph = (code: string) => renderComponent(ServiceIcon, { code }).replace(/ width="\d+" height="\d+"/, "");

test("🔴 the seed has 20 service codes, and the filter renders one icon beside each", () => {
  expect(SEED_CODES.length).toBe(20);
  const html = renderClient(ProviderCatalogue, { all: [P("a", 1, SEED_CODES)], types: [] });
  for (const code of SEED_CODES) {
    const box = html.match(new RegExp(`data-testid="service-${code}"[\\s\\S]*?</label>`))?.[0] ?? "";
    expect(box, code).toMatch(/<svg[^>]*aria-hidden="true"/);
  }
});

test("🔴 no two services share an icon, except the neutral bullet — and the bullet is only for services with no fitting glyph", () => {
  const own = SEED_CODES.filter(hasOwnServiceIcon);
  expect(new Set(own.map(glyph)).size).toBe(own.length);
  // Every code is either drawn or explicitly declared neutral: no silent gaps.
  expect(SEED_CODES.filter((c) => !hasOwnServiceIcon(c)).sort()).toEqual([...NEUTRAL_SERVICES].sort());
  for (const c of NEUTRAL_SERVICES) expect(glyph(c)).toBe(glyph("never_seen_code"));
  for (const c of own) expect(glyph(c)).not.toBe(glyph("never_seen_code"));
});

test("sort options each carry a distinct icon, rendered in the page", () => {
  const html = renderClient(ProviderCatalogue, { all: [P("a", 1)], types: [] });
  const icons = SORT_KEYS.map((k) => {
    const box = html.match(new RegExp(`data-testid="sort-${k}"[\\s\\S]*?</label>`))?.[0] ?? "";
    expect(box, k).toMatch(/<svg[^>]*aria-hidden="true"/);
    return renderComponent(SortIcon, { sort: k });
  });
  expect(new Set(icons).size).toBe(SORT_KEYS.length);
});

test("🔴 the featured row is chosen by the depot figures, labelled by that criterion", () => {
  const all = [P("a", 2), P("b", 9), P("c", null), P("d", 5), P("e", 7), P("f", 0)];
  const html = renderClient(ProviderCatalogue, { all, types: [] });
  const featured = html.match(/data-testid="provider-featured"[\s\S]*?<\/section>/)?.[0] ?? "";
  const names = [...featured.matchAll(/class="ct-mc__title">([A-Z]+)</g)].map((m) => m[1]);
  expect(names).toEqual(["B", "E", "D"]);
  expect(visibleText(featured)).toContain("Most depots");
  expect(visibleText(featured)).toMatch(/not by payment/);
  // The grid still lists EVERY company (specs count its rows).
  const rows = [...html.matchAll(/data-testid="provider-row"[\s\S]*?class="ct-mc__title">([A-Z]+)</g)].map((m) => m[1]);
  expect(rows.sort()).toEqual(["A", "B", "C", "D", "E", "F"]);

  // Change the data, the row follows: a literal list would not.
  const html2 = renderClient(ProviderCatalogue, { all: [P("a", 20), ...all.slice(1)], types: [] });
  const f2 = html2.match(/data-testid="provider-featured"[\s\S]*?<\/section>/)?.[0] ?? "";
  expect([...f2.matchAll(/class="ct-mc__title">([A-Z]+)</g)].map((m) => m[1])).toEqual(["A", "B", "E"]);
});

test("🔴 the featured row is absent when a filter or a non-default sort is active", () => {
  const all = [P("a", 2, ["gps"]), P("b", 9, ["gps"]), P("c", 5)];
  const has = (html: string) => html.includes('data-testid="provider-featured"');
  expect(has(renderClient(ProviderCatalogue, { all, types: [] }))).toBe(true);
  expect(has(renderClient(ProviderCatalogue, { all, types: [], initial: { country: null, services: ["gps"], camperType: null } }))).toBe(false);
  expect(has(renderClient(ProviderCatalogue, { all, types: [], initial: { country: "DE", services: [], camperType: null } }))).toBe(false);
  expect(has(renderClient(ProviderCatalogue, { all, types: [], initialSort: "fleet" }))).toBe(false);
});

test("🔴 the neutral icon is the bullet, an unknown code never borrows a real glyph, and each sort draws its own", () => {
  const x = renderComponent(ServiceIcon, { code: "x" });
  expect(x).toContain('<circle cx="12" cy="12" r="2.5" fill="currentColor"');
  expect(x).not.toContain("<path");
  const sorts = SORT_KEYS.map((k) => renderComponent(SortIcon, { sort: k }));
  expect(sorts.some((h) => h.includes("<path"))).toBe(true);
  expect(new Set(sorts).size).toBe(4);
  expect(sorts[0]).not.toBe(sorts[1]);
});

test("🔴 the selected sort has a visible state and the radio name is just its label", () => {
  const html = renderClient(ProviderCatalogue, { all: [P("a", 1)], types: [], initialSort: "fleet" });
  const label = (k: string) => html.match(new RegExp(`data-testid="sort-${k}"[\\s\\S]*?</label>`))?.[0] ?? "";
  expect(label("fleet")).toContain('checked=""');
  expect(label("name")).not.toContain('checked=""');
  expect(label("fleet")).toMatch(/has-\[:checked\]:border-heading/);
  expect(visibleText(label("fleet"))).not.toMatch(/selected/);
  expect(label("fleet")).not.toContain("(selected)");
});

test("featured copy never states a count (no «The 1 companies», no «The 3» on a tie)", () => {
  for (const all of [[P("a", 4)], [P("a", 9), P("b", 9), P("c", 9), P("d", 9)]]) {
    const t = visibleText(renderClient(ProviderCatalogue, { all, types: [] }).match(/data-testid="provider-featured"[\s\S]*?<\/section>/)?.[0] ?? "");
    expect(t).not.toMatch(/The \d/);
    expect(t).toContain("Companies stating the most depots");
  }
});

test("no depot figures → no featured row, nothing invented", () => {
  expect(featuredByDepots([P("a", null), P("b", 0)])).toEqual([]);
  const html = renderClient(ProviderCatalogue, { all: [P("a", null)], types: [] });
  expect(html).not.toContain("provider-featured");
  expect(FEATURED_COUNT).toBe(3);
});
