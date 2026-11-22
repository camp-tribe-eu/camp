import { expect, test } from "@playwright/test";
import { renderAsyncComponent } from "./render-component";

// CAMP-534. Те, що читач побачить: сторінка компанії в ПУБЛІЧНІЙ збірці.
// Читаємо віддану HTML, а не прапорець.
//
// Режим — константа модуля (`environment.ts`), тож змінну виставляємо ДО
// імпорту сторінки, а імпорт робимо динамічно, з чистого кешу модулів.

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

async function loadPublicPage() {
  const before = process.env.NEXT_PUBLIC_SITE_MODE;
  process.env.NEXT_PUBLIC_SITE_MODE = "public";
  // Кеш модулів воркера спільний із іншими специфікаціями, тож стару
  // (закриту) копію збережено й ПОВЕРНЕНО в `finally`: інакше публічні
  // копії лишились би в кеші й зламали б сусідні тести.
  const isSrc = (k: string) => /[\\/]apps[\\/]web[\\/]src[\\/]/.test(k);
  const saved = Object.entries(require.cache).filter(([k]) => isSrc(k));
  for (const [k] of saved) delete require.cache[k];
  try {
    const env = await import("@/lib/environment");
    expect(env.isPublic, "тест не потрапив у публічний режим").toBe(true);
    const mod = (await import(
      "@/app/camper-rental/providers/[slug]/page"
    )) as unknown as { default: unknown };
    // Під CJS-транспіляцією `default` буває загорнутий ще раз.
    const comp = (
      typeof mod.default === "function"
        ? mod.default
        : (mod.default as { default: unknown }).default
    ) as (p: { params: Promise<{ slug: string }> }) => Promise<unknown>;
    return comp;
  } finally {
    for (const k of Object.keys(require.cache)) {
      if (isSrc(k)) delete require.cache[k];
    }
    for (const [k, m] of saved) require.cache[k] = m;
    if (before === undefined) delete process.env.NEXT_PUBLIC_SITE_MODE;
    else process.env.NEXT_PUBLIC_SITE_MODE = before;
  }
}

async function render(page: Awaited<ReturnType<typeof loadPublicPage>>, body: object) {
  const real = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;
  try {
    return await renderAsyncComponent(page, {
      params: Promise.resolve({ slug: String(( body as { slug: string }).slug) }),
    });
  } finally {
    globalThis.fetch = real;
  }
}

test("public: компанія зі згодою — сторінка віддає її назву", async () => {
  const page = await loadPublicPage();
  const html = await render(page, {
    ...base,
    slug: "nordic-campers",
    name: "Nordic Campers",
    consentAt: "2026-11-20",
  });
  expect(html).toContain("Nordic Campers");
});

test("public: компанія без згоди — сторінка не віддається (404), назви в HTML немає", async () => {
  const page = await loadPublicPage();
  let html: string | null = null;
  let error: unknown = null;
  try {
    html = await render(page, {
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
