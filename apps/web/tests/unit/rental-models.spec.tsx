/* eslint-disable @typescript-eslint/no-require-imports -- a fresh module per site mode needs require() and its cache */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

import CamperModelCard from "@/components/camper-model-card";
import CamperModelView from "@/components/camper-model-view";
import RentalPicker from "@/components/rental-picker";
import RentalResults from "@/components/rental-results";
import TestViewNotice from "@/components/test-view-notice";
import { bindDateRange, checkRange, companyHref, DAY, rangeFromQuery, validDay } from "@/lib/rental-dates";
import { consented, listModels, publishedCountries } from "@/lib/rental-models";
import { groupByCountry, modelsForType, type CamperModel } from "@/lib/rental-models";
import type { Provider, VehicleRow } from "@/lib/rental-providers";
import { renderClient, renderComponent, rendersNothing } from "./render-component";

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
  sourceUrl: "https://www.mcrent.eu/about-mcrent/",
  sourceCheckedOn: "2026-11-02T00:00:00.000Z",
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
    // Comments removed first: a notice that is commented out is not there.
    const live = (f: string) =>
      readFileSync(f, "utf8").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const f of ["page.tsx", "[country]/page.tsx", "providers/page.tsx", "providers/[slug]/page.tsx"]) {
      const src = live(join(root, f));
      expect(src, f).toMatch(/^\s*<TestViewNotice \/>\s*$/m);
    }
    expect(readFileSync(join(root, "campers/[provider]/[model]/page.tsx"), "utf8")).toContain("CamperModelView");
    expect(live(join(__dirname, "../../src/components/camper-model-view.tsx"))).toMatch(/^\s*<TestViewNotice \/>\s*$/m);
    expect(live(join(__dirname, "../../src/components/rental-dates.tsx"))).toMatch(/bindDateRange\(root\.current/);
  });
});

const PRICE = /[€$£]\s?\d|\d\s?(€|EUR|eur)\b|per (day|night)|\/ ?(day|night)|from \d/i;

test.describe("no price in any card or result", () => {
  test("🔴 card and results carry no price text", () => {
    const base = {
      shown: [prov("mcrent", ["DE"])],
      models: [model()],
      filters: { country: null, services: [], camperType: null },
      types: [],
      dates: checkRange(null, null),
    };
    expect(renderComponent(CamperModelCard, { m: model() })).not.toMatch(PRICE);
    expect(renderComponent(RentalResults, base)).not.toMatch(PRICE);
  });
  test("🔴 the model link goes to the model page, not to #", () => {
    const html = renderComponent(CamperModelCard, { m: model() });
    expect(html).toContain('href="/camper-rental/campers/mcrent/urban-standard"');
    expect(html).not.toMatch(/href="#"/);
  });
});

test.describe("Cyprus is not shown", () => {
  const rentEasy = model({}, { providerSlug: "rent-easy", providerName: "Rent Easy", countries: ["DE", "CY"] });
  test("🔴 model page", () => {
    const html = renderComponent(CamperModelView, { m: rentEasy });
    expect(html).toContain("Germany");
    expect(html).not.toMatch(/Cyprus|Κύπρος/);
  });
  test("🔴 results grouping", () => {
    const html = renderComponent(RentalResults, {
      shown: [prov("rent-easy", ["DE", "CY"])],
      models: [rentEasy],
      filters: { country: null, services: [], camperType: null },
      types: [],
      dates: checkRange(null, null),
    });
    expect(html).toContain('data-country="DE"');
    expect(html).not.toContain('data-country="CY"');
    expect(html).not.toContain("Cyprus");
    expect(publishedCountries(["CY", "DE"])).toEqual(["DE"]);
  });
});

test.describe("model page countries carry source and read date", () => {
  test("shown with a link to the source", () => {
    const html = renderComponent(CamperModelView, { m: model() });
    const block = html.split('data-testid="model-countries"')[1].split("</p>")[0];
    expect(block).toContain("2 November 2026");
    expect(block).toContain('href="https://www.mcrent.eu/about-mcrent/"');
  });
});

// ── consent gate, failure handling, noindex — on the real functions ──────
const realFetch = globalThis.fetch;
const PAGE = (slug: string) => ({
  slug, name: slug, homeCountry: "DE", website: null, sourceUrl: null, sourceCheckedOn: null,
  vehicles: [vehicle({ slug: `${slug}-m` })],
});
const stubApi = (rows: Array<Record<string, unknown>>, status = 200) => {
  globalThis.fetch = (async (url: string) => {
    const u = String(url);
    if (status !== 200) return new Response("{}", { status });
    const m = /\/rental\/providers\/(.+)$/.exec(u);
    if (m) return Response.json(PAGE(m[1]));
    return Response.json(rows.map((r) => ({ ...prov(String(r.slug), ["DE"]), ...r })));
  }) as typeof fetch;
};
const ROWS = [{ slug: "agreed", consentAt: "2026-11-20" }, { slug: "silent" }, { slug: "blank", consentAt: " " }];

test.describe("consent gate (public mode)", () => {
  test.afterEach(() => { globalThis.fetch = realFetch; });

  test("🔴 public: only a company with a consent date has model pages", async () => {
    stubApi(ROWS);
    const pub = await listModels("public");
    expect(pub.map((m) => m.providerSlug)).toEqual(["agreed"]);
    expect(consented({}, "public")).toBe(false);
    expect(consented({ consentAt: "2026-11-20" }, "public")).toBe(true);
  });
  test("🔴 public with the field absent everywhere: zero models", async () => {
    stubApi([{ slug: "a" }, { slug: "b" }]);
    expect(await listModels("public")).toHaveLength(0);
  });
  test("closed: every company has pages", async () => {
    stubApi(ROWS);
    expect((await listModels("closed")).map((m) => m.providerSlug).sort()).toEqual(["agreed", "blank", "silent"]);
  });
  test("🔴 a failed answer throws and is not remembered", async () => {
    stubApi([], 503);
    await expect(listModels("closed")).rejects.toThrow(/503/);
    stubApi(ROWS);
    expect(await listModels("closed")).toHaveLength(3);
  });
  test("🔴 the real route: public build has no static params and 404s, closed has pages; noindex", async () => {
    const load = () => {
      for (const k of Object.keys(require.cache))
        if (k.includes("/apps/web/src/")) delete require.cache[k];
      return require("@/app/camper-rental/campers/[provider]/[model]/page");
    };
    const prev = process.env.NEXT_PUBLIC_SITE_MODE;
    try {
      stubApi(ROWS);
      process.env.NEXT_PUBLIC_SITE_MODE = "public";
      let route = load();
      expect(await route.generateStaticParams()).toEqual([{ provider: "agreed", model: "agreed-m" }]);
      await expect(
        route.default({ params: Promise.resolve({ provider: "silent", model: "silent-m" }) }),
      ).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/);
      delete process.env.NEXT_PUBLIC_SITE_MODE;
      route = load();
      expect(await route.generateStaticParams()).toHaveLength(3);
      const meta = await route.generateMetadata({ params: Promise.resolve({ provider: "silent", model: "silent-m" }) });
      expect(meta.robots).toEqual({ index: false, follow: true });
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_SITE_MODE;
      else process.env.NEXT_PUBLIC_SITE_MODE = prev;
    }
  });
});

test.describe("test-view notice follows the build's site mode", () => {
  test("🔴 default mode comes from SITE_MODE, not a constant", () => {
    const render = (mode?: string) => {
      for (const k of Object.keys(require.cache))
        if (k.includes("/apps/web/src/")) delete require.cache[k];
      const prev = process.env.NEXT_PUBLIC_SITE_MODE;
      if (mode) process.env.NEXT_PUBLIC_SITE_MODE = mode; else delete process.env.NEXT_PUBLIC_SITE_MODE;
      try {
        const N = require("@/components/test-view-notice").default;
        return renderComponent(N, {});
      } finally {
        if (prev === undefined) delete process.env.NEXT_PUBLIC_SITE_MODE; else process.env.NEXT_PUBLIC_SITE_MODE = prev;
      }
    };
    expect(render("public")).toBe("");
    expect(render(undefined)).toContain("have not yet agreed to be listed");
  });
});

test.describe("date binding in a real browser", () => {
  const html = () => renderClient(require("@/components/rental-dates").default, {});
  test("🔴 end before start blocks the form and shows why; a valid range lets it go", async ({ page }) => {
    const code = [
      `const DAY = ${DAY};`,
      validDay.toString(),
      checkRange.toString(),
      bindDateRange.toString(),
      `bindDateRange(document.querySelector('[data-testid=picker-dates]'), checkRange);`,
    ].join("\n");
    await page.setContent(`<form id="f" action="about:blank#sent">${html()}<button type="submit">go</button></form>`);
    await page.addScriptTag({ content: code });
    await page.getByTestId("picker-from").fill("2027-06-10");
    await page.getByTestId("picker-to").fill("2027-06-05");
    await expect(page.getByTestId("picker-dates-error")).toHaveText(/after the pick-up/);
    expect(await page.evaluate(() => (document.getElementById("f") as HTMLFormElement).checkValidity())).toBe(false);
    await page.getByRole("button", { name: "go" }).click();
    expect(page.url()).not.toContain("#sent");
    // Same day: the native `min` allows it, only our validity message blocks it.
    await page.getByTestId("picker-to").fill("2027-06-10");
    expect(await page.evaluate(() => (document.getElementById("f") as HTMLFormElement).checkValidity())).toBe(false);
    await page.getByTestId("picker-to").fill("2027-06-17");
    await expect(page.getByTestId("picker-dates-error")).toBeHidden();
    expect(await page.evaluate(() => (document.getElementById("f") as HTMLFormElement).checkValidity())).toBe(true);
  });
});
