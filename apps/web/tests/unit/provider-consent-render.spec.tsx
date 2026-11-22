import { expect, test } from "@playwright/test";
import ProviderPageView from "@/app/camper-rental/providers/[slug]/page";
import { siteMode } from "@/lib/environment";
import { renderAsyncComponent } from "./render-component";

// CAMP-534. Те, що читач побачить: сторінка компанії в ПУБЛІЧНІЙ збірці.
// Читаємо віддану HTML, а не прапорець.
//
// Режим береться з `siteMode()` у момент виклику, тож сторінка імпортована
// статично, як в інших спеках, а змінну виставляємо на час рендеру.

const base = {
  intro: "A Finnish company that hands over vehicles at four depots.",
  whatToKnow: null,
  legalName: null,
  registrationNumber: null,
  homeCountry: "FI",
  website: "https://example.test",
  email: null,
  phone: null,
  declaredDepotCount: 4,
  declaredFleetSize: 60,
  foundedYear: 2011,
  sourceUrl: "https://example.test/about",
  sourceCheckedOn: "2026-11-03",
  services: [],
  vehicles: [],
  reviewProfiles: [],
};

/** Режим читається під час виклику (`siteMode()`), тож змінної досить. */
async function renderPublic(body: object): Promise<string> {
  const before = process.env.NEXT_PUBLIC_SITE_MODE;
  process.env.NEXT_PUBLIC_SITE_MODE = "public";
  const real = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;
  try {
    expect(siteMode(), "тест не потрапив у публічний режим").toBe("public");
    return await renderAsyncComponent(ProviderPageView, {
      params: Promise.resolve({ slug: String((body as { slug: string }).slug) }),
    });
  } finally {
    globalThis.fetch = real;
    if (before === undefined) delete process.env.NEXT_PUBLIC_SITE_MODE;
    else process.env.NEXT_PUBLIC_SITE_MODE = before;
  }
}

test("public: компанія зі згодою — сторінка віддає її назву", async () => {
  const html = await renderPublic({
    ...base,
    slug: "nordic-campers",
    name: "Nordic Campers",
    consentAt: "2026-11-20",
  });
  expect(html).toContain("Nordic Campers");
});

test("public: компанія без згоди — сторінка не віддається (404), назви в HTML немає", async () => {
  let html: string | null = null;
  let error: unknown = null;
  try {
    html = await renderPublic({
      ...base,
      slug: "silent-rent",
      name: "Silent Rent",
      consentAt: null,
    });
  } catch (e) {
    error = e;
  }
  expect(html, "сторінка без згоди відрендерилась").toBeNull();
  expect(String((error as { digest?: string })?.digest ?? error)).toContain(
    "NEXT_HTTP_ERROR_FALLBACK;404",
  );
});
