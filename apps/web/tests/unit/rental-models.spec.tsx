import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

import CamperModelCard from "@/components/camper-model-card";
import CamperModelView from "@/components/camper-model-view";
import RentalPicker from "@/components/rental-picker";
import RentalResults from "@/components/rental-results";
import TestViewNotice from "@/components/test-view-notice";
import { checkRange, companyHref, rangeFromQuery } from "@/lib/rental-dates";
import { groupByCountry, modelsForType, type CamperModel } from "@/lib/rental-models";
import type { Provider, VehicleRow } from "@/lib/rental-providers";
import { renderComponent, rendersNothing } from "./render-component";

// CAMP-444: camper model pages, dates, results, test-view notice.
// Everything here reads the HTML a reader is served.

const vehicle = (over: Partial<VehicleRow> = {}): VehicleRow => ({
  name: "Urban Standard",
  slug: "urban-standard",
  berths: 4,
  belted_seats: 4,
  length_cm: 496,
  camper_type_slug: "van",
  camper_type_name: "Campervan",
  camper_type_said: "The original van in a small space",
  camper_type_checked_on: "2026-11-03T00:00:00.000Z",
  source_url: "https://www.mcrent.eu/motorhome-rv/models/",
  source_checked_on: "2026-11-02T00:00:00.000Z",
  ...over,
});

const model = (v: Partial<VehicleRow> = {}, over: Partial<CamperModel> = {}): CamperModel => ({
  providerSlug: "mcrent",
  providerName: "McRent",
  providerHome: "DE",
  website: "https://www.mcrent.eu",
  countries: ["DE", "AT"],
  vehicle: vehicle(v),
  ...over,
});

const prov = (slug: string, countries: string[]): Provider => ({
  slug,
  name: slug.toUpperCase(),
  homeCountry: "DE",
  website: "https://example.test",
  declaredDepotCount: null,
  declaredFleetSize: null,
  foundedYear: null,
  serviceCount: 0,
  vehicleCount: 1,
  reviewProfiles: [],
  serviceCodes: [],
  countries,
  camperTypeSlugs: ["van"],
  untypedVehicleCount: 0,
});

test.describe("model page shows only what we hold", () => {
  test("held specs are printed and the partner placeholder stands where prices would be", () => {
    const html = renderComponent(CamperModelView, { m: model() });
    expect(html).toContain("<h1");
    expect(html).toContain("Urban Standard");
    expect(html).toMatch(/Berths<\/dt><dd>4</);
    expect(html).toMatch(/Length<\/dt><dd>4\.96 m</);
    expect(html).toContain('data-testid="partner-placeholder"');
    expect(html).toContain("after the partner connection");
    expect(html).toContain('data-camper-icon="van"');
  });

  test("🔴 no price, currency or per-day figure anywhere in the page", () => {
    const html = renderComponent(CamperModelView, { m: model() });
    expect(html).not.toMatch(/[€$£]\s?\d|\d\s?(€|EUR|eur)\b|per (day|night)|\/ ?(day|night)|from \d/i);
  });

  test("a spec we do not hold is left out, not filled in", () => {
    const html = renderComponent(CamperModelView, {
      m: model({ berths: null, belted_seats: null, length_cm: null }),
    });
    expect(html).not.toContain("Berths");
    expect(html).not.toContain("Belted seats");
    expect(html).not.toContain("Length");
    expect(html).toContain("lists no specifications we hold");
  });

  test("the company link is the plain website, with no dates", () => {
    expect(companyHref("https://www.mcrent.eu")).toBe("https://www.mcrent.eu");
    expect(companyHref(null)).toBeNull();
    const html = renderComponent(CamperModelCard, { m: model() });
    expect(html).toContain('href="https://www.mcrent.eu"');
    expect(html).not.toMatch(/href="https:\/\/www\.mcrent\.eu[^"]*[?&](from|to|date)/);
  });
});

test.describe("🔴 no company image anywhere in the rental pages", () => {
  const results = () =>
    renderComponent(RentalResults, {
      shown: [prov("mcrent", ["DE", "AT"])],
      models: [model()],
      filters: { country: null, services: [], camperType: null },
      types: [{ slug: "van", name: "Campervan", position: 10 }],
      dates: checkRange(null, null),
    });

  test("rendered HTML has no <img> or background URL pointing off-site (own flags only)", () => {
    for (const html of [
      renderComponent(CamperModelView, { m: model() }),
      renderComponent(CamperModelCard, { m: model() }),
      results(),
    ]) {
      // Our own flags are `<img src="/flags/..">`; nothing may point off-site.
      for (const tag of html.match(/<img\b[^>]*>/gi) ?? [])
        expect(tag).toMatch(/src="\/(?!\/)/);
      expect(html).not.toMatch(/<img\b[^>]*src="(https?:)?\/\//i);
      expect(html).not.toMatch(/url\(\s*['"]?https?:/i);
    }
  });

  test("the rental page sources load no remote image", () => {
    const root = join(__dirname, "../../src");
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const f = join(d, n);
        if (statSync(f).isDirectory()) walk(f);
        else if (/\.(tsx|ts)$/.test(n)) files.push(f);
      }
    };
    walk(join(root, "app/camper-rental"));
    for (const n of ["camper-model-card", "camper-model-view", "rental-results", "rental-dates", "provider-catalogue"])
      files.push(join(root, "components", `${n}.tsx`));
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/<img\b|next\/image|<Image\b/);
    }
  });
});

test.describe("dates", () => {
  test("🔴 return before pick-up is an error", () => {
    expect(checkRange("2027-06-10", "2027-06-05").error).toMatch(/after the pick-up/);
    expect(checkRange("2027-06-10", "2027-06-10").error).not.toBeNull();
    expect(checkRange("2027-06-10", "2027-06-17").error).toBeNull();
  });
  test("not a calendar day is an error, and is dropped", () => {
    const r = checkRange("2027-02-30", "2027-03-05");
    expect(r.error).toMatch(/pick-up date is not a valid/);
    expect(r.from).toBeNull();
    expect(checkRange(null, null)).toEqual({ from: null, to: null, error: null });
  });
  test("read from the address", () => {
    expect(rangeFromQuery("?type=van&from=2027-06-10&to=2027-06-17").to).toBe("2027-06-17");
    expect(rangeFromQuery("?from=2027-06-10&to=2027-06-01").error).not.toBeNull();
  });
  test("the results show the error, and the kept range when valid", () => {
    const base = {
      shown: [prov("mcrent", ["DE"])],
      models: [model()],
      filters: { country: null, services: [], camperType: null },
      types: [],
    };
    const bad = renderComponent(RentalResults, { ...base, dates: checkRange("2027-06-10", "2027-06-05") });
    expect(bad).toContain('data-testid="results-dates-error"');
    const ok = renderComponent(RentalResults, { ...base, dates: checkRange("2027-06-10", "2027-06-17") });
    expect(ok).toContain("Dates kept: 2027-06-10 to 2027-06-17");
    expect(ok).not.toContain("results-dates-error");
  });
  test("the picker carries a date pair named from and to", () => {
    const html = renderComponent(RentalPicker, {
      heading: "h", submitLabel: "Go", action: "/camper-rental/providers", countries: [], types: [],
    });
    expect(html).toMatch(/<input[^>]*type="date"[^>]*name="from"/);
    expect(html).toMatch(/<input[^>]*type="date"[^>]*name="to"/);
  });
});

test.describe("results", () => {
  test("type narrows models; country narrows the grouping", () => {
    const all = [model(), model({ slug: "x", camper_type_slug: "caravan" })];
    expect(modelsForType(all, "van")).toHaveLength(1);
    expect(modelsForType(all, null)).toHaveLength(2);
    const g = groupByCountry([prov("a", ["DE", "AT"]), prov("b", ["AT"])], "AT");
    expect([...g.keys()]).toEqual(["AT"]);
    expect(g.get("AT")).toHaveLength(2);
  });
  test("no match says so", () => {
    const html = renderComponent(RentalResults, {
      shown: [prov("mcrent", ["DE"])],
      models: [model()],
      filters: { country: null, services: [], camperType: "caravan" },
      types: [{ slug: "caravan", name: "Caravan", position: 50 }],
      dates: checkRange(null, null),
    });
    expect(html).toContain('data-testid="results-none"');
    expect(html).not.toContain("model-card");
  });
});

test.describe("test-view notice", () => {
  test("🔴 shown while closed, absent in public mode", () => {
    const closed = renderComponent(TestViewNotice, { mode: "closed" as const });
    expect(closed).toContain("have not yet agreed to be listed");
    expect(closed).toContain('data-testid="test-view-notice"');
    expect(rendersNothing(TestViewNotice, { mode: "public" as const })).toBe(true);
  });
  test("every rental route renders the notice", () => {
    const root = join(__dirname, "../../src/app/camper-rental");
    for (const f of ["page.tsx", "[country]/page.tsx", "providers/page.tsx", "providers/[slug]/page.tsx"])
      expect(readFileSync(join(root, f), "utf8"), f).toContain("<TestViewNotice />");
    expect(readFileSync(join(root, "campers/[provider]/[model]/page.tsx"), "utf8")).toContain("CamperModelView");
    expect(readFileSync(join(__dirname, "../../src/components/camper-model-view.tsx"), "utf8")).toContain("<TestViewNotice />");
  });
});
