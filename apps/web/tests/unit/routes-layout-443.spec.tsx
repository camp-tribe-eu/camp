import { expect, test } from "@playwright/test";
import RoutePage from "@/app/routes/[slug]/page";
import RoutesIndex from "@/app/routes/page";
import RouteLibrary, { type RouteCard } from "@/components/route-library";
import RouteMapEmbed from "@/components/route-map-embed";
import { READ_CENTERED } from "@/components/layout";
import { AI_LABEL } from "@/lib/page-photos";
import { CAMPSITES_PER_STAGE, STAGE_RADIUS_M } from "@/lib/routes";
import { SERVICE_KINDS, SERVICE_RADIUS_M } from "@/lib/route-services";
import { ROUTE_FIXTURE } from "../fixtures/route";
import { renderAsyncComponent, renderClient } from "./render-component";

// CAMP-443 (17, 18, 20, 25, 27) — routes pages.
//
// 🔴 Every assertion reads the HTML that was rendered, not a constant: the
// centring is looked for on the element that carries a heading, the photo is
// looked for as an <img> inside the card's link, the icons as the elements
// inside each service row.

const route = ROUTE_FIXTURE;

// Second route: its own slug has its own generated photo in page-photos.json.
const route2 = { ...route, id: "es-andalusia", slug: "andalusia-in-winter", name: "Andalusia" };

/** One service as the API writes it, spelled out by hand. */
const wire = (kind: string) => ({
  kind,
  osmRef: `n${kind.length}`,
  name: `Named ${kind}`,
  lat: 46.1,
  lon: -1.1,
  metres: 1234,
  phone: null,
  website: null,
  openingHours: null,
});
const PRESENT = ["fuel", "charging", "water", "dump", "groceries", "food", "shelter", "rest_area", "service_area"];

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

async function withApi(run: () => Promise<void>) {
  const real = globalThis.fetch;
  globalThis.fetch = ((url: string) =>
    Promise.resolve().then(() => {
      const u = String(url);
      if (u.includes("/routes/content")) {
        return json(
          /\/routes\/content\/.+/.test(u) ? route : { routes: [route, route2] },
        );
      }
      if (u.includes("/routes/near")) {
        return json({
          groups: route.stages.map((s) => ({ lat: s.lat, lon: s.lon, spots: [] })),
          perPoint: CAMPSITES_PER_STAGE,
          radiusMetres: STAGE_RADIUS_M,
          returned: 0,
        });
      }
      if (u.includes("/routes/services")) {
        return json({
          groups: route.stages.map((s) => ({
            lat: s.lat,
            lon: s.lon,
            services: PRESENT.map(wire),
          })),
          radiusMetres: SERVICE_RADIUS_M,
          perKind: 1,
          returned: 0,
          truncated: false,
        });
      }
      if (u.includes("/pages/routes")) {
        return json({
          slug: "routes",
          title: "Camping routes",
          metaTitle: null,
          metaDescription: null,
          noindex: false,
          sections: [
            {
              type: "prose",
              variant: null,
              slot: null,
              heading: null,
              subheading: null,
              body: "INTRO-MARKER from the CMS.",
              imageUrl: null,
              imageAlt: null,
              ctaHref: null,
              ctaLabel: null,
              items: null,
            },
          ],
        });
      }
      // Anything else (CMS page, photo slot, counts) is a failed read —
      // the pages must survive that, and this is where it is proved.
      throw new Error(`ECONNREFUSED ${u}`);
    })) as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = real;
  }
}

/** The opening tag (attributes included) of the element with this attribute. */
function openingTag(html: string, attr: string): string {
  const at = html.indexOf(attr);
  if (at < 0) throw new Error(`${attr} is not in the rendered HTML`);
  const start = html.lastIndexOf("<", at);
  return html.slice(start, html.indexOf(">", at) + 1);
}

const centred = (tag: string) =>
  tag.includes("mx-auto") && tag.includes("max-w-read");

const card = (over: Partial<RouteCard> = {}): RouteCard => ({
  slug: "alps",
  name: "Alps",
  summary: "A route",
  region: "Savoie",
  countries: ["fr"],
  countryNames: ["France"],
  days: 5,
  nights: 4,
  months: [7],
  monthsLabel: "July",
  suits: ["families"],
  distance: "500 km in a straight line",
  photo: null,
  ...over,
});

test.describe("443/17: a route card carries its photo", () => {
  test("a card with a photo renders an <img> with that src, inside the card link, labelled as generated", () => {
    const html = renderClient(RouteLibrary, {
      routes: [
        card({
          photo: { src: "/photos/route/alps.webp", alt: "x", ai: true },
        }),
      ],
    });
    const link = /<a [^>]*href="\/routes\/alps"[\s\S]*?<\/a>/.exec(html);
    expect(link, "no card link").not.toBeNull();
    expect(link![0]).toMatch(/<img [^>]*src="\/photos\/route\/alps\.webp"/);
    expect(link![0]).toContain(AI_LABEL);
  });

  test("a card without a photo has no <img> and no placeholder", () => {
    const html = renderClient(RouteLibrary, { routes: [card()] });
    expect(html).not.toContain("<img");
    expect(html).not.toContain("photo-placeholder");
  });

  test("each card gets ITS OWN route's photo; the owner's page-level slot is not used", async () => {
    let html = "";
    // The owner has filled the slot: if cards read it, both would show it.
    const real = globalThis.fetch;
    await withApi(async () => {
      const inner = globalThis.fetch;
      globalThis.fetch = ((u: string) =>
        String(u).includes("/pages/photo-slot/route-hero")
          ? Promise.resolve(json({ src: "/owner-slot.webp", alt: "o" }))
          : inner(u)) as typeof fetch;
      html = await renderAsyncComponent(RoutesIndex, {});
      globalThis.fetch = inner;
    });
    expect(globalThis.fetch).toBe(real);
    const cardOf = (slug: string) =>
      new RegExp(`<a [^>]*href="/routes/${slug}"[\\s\\S]*?</a>`).exec(html)![0];
    expect(cardOf(route.slug)).toContain(`src="/photos/route/${route.slug}.webp"`);
    expect(cardOf(route2.slug)).toContain(`src="/photos/route/${route2.slug}.webp"`);
    expect(cardOf(route.slug)).not.toContain(route2.slug + ".webp");
    expect(cardOf(route2.slug)).not.toContain("owner-slot");
  });

  test("a card photo is sized for a two-column grid, not for the full width", () => {
    const html = renderClient(RouteLibrary, {
      routes: [card({ photo: { src: "/photos/route/france-atlantic-coast.webp", alt: "", ai: true } })],
    });
    const img = /<img [^>]*>/.exec(html)![0];
    expect(img).toContain('sizes="(min-width: 768px) 50vw, 100vw"');
  });
});

test.describe("443/18+20: the index text is centred", () => {
  test("the intro wrapper and the 'How these routes…' section carry the centred read measure", async () => {
    let html = "";
    await withApi(async () => {
      html = await renderAsyncComponent(RoutesIndex, {});
    });
    expect(READ_CENTERED).toContain("max-w-read");
    // The intro: the element that wraps the CMS text carries the measure.
    const at = html.indexOf("INTRO-MARKER"); 
    expect(at, "the CMS intro is not on the page").toBeGreaterThan(0);
    const before = html.slice(0, at);
    const wrapper = before.slice(before.lastIndexOf('<div class="mt-6'));
    expect(centred(wrapper.slice(0, wrapper.indexOf(">") + 1))).toBe(true);
    expect(centred(openingTag(html, 'aria-labelledby="how-heading"'))).toBe(true);
    // The heading is inside that same section, not a sibling above it.
    const sec = /<section[^>]*aria-labelledby="how-heading"[\s\S]*?<\/section>/.exec(html);
    expect(sec![0]).toContain('id="how-heading"');
  });
});

test.describe("443/25+27: route page stages", () => {
  test("the stage list is the centred measure; the section itself stays full width", async () => {
    let html = "";
    await withApi(async () => {
      html = await renderAsyncComponent(
        RoutePage,
        { params: Promise.resolve({ slug: route.slug }) },
        { omit: [RouteMapEmbed] },
      );
    });
    expect(centred(openingTag(html, 'data-testid="route-stages"'))).toBe(true);
    expect(centred(openingTag(html, 'aria-labelledby="stages-heading"'))).toBe(false);
  });

  test("every service row has its own hidden icon, with the right drawing", async () => {
    let html = "";
    await withApi(async () => {
      html = await renderAsyncComponent(
        RoutePage,
        { params: Promise.resolve({ slug: route.slug }) },
        { omit: [RouteMapEmbed] },
      );
    });
    const paths: Record<string, string> = {};
    for (const kind of PRESENT) {
      const rows = [...html.matchAll(new RegExp(`<div[^>]*data-testid="service-${kind}"[\\s\\S]*?</dt>`, "g"))];
      expect(rows.length, `${kind}: found rows`).toBe(route.stages.length);
      const dt = rows[0][0].slice(rows[0][0].lastIndexOf("<dt"));
      const span = new RegExp(`<span[^>]*data-testid="service-icon-${kind}"[^>]*>`).exec(dt);
      expect(span, `${kind}: no icon in its <dt>`).not.toBeNull();
      expect(span![0], `${kind}: icon is read aloud`).toContain('aria-hidden="true"');
      const d = /<svg[\s\S]*?<path d="([^"]+)"/.exec(dt);
      expect(d, `${kind}: no svg drawing`).not.toBeNull();
      expect(/<svg[^>]*aria-hidden="true"/.test(dt), `${kind}: svg not hidden`).toBe(true);
      paths[kind] = d![1];
    }
    // Hand-written, not derived from the map: electricity's bolt.
    expect(paths.charging).toBe("M13 2.5 5 13.5h5.5L10 21.5l8-11h-5.5z");
    // No two kinds share a drawing (a swapped or borrowed icon is a lie).
    const seen = Object.values(paths);
    expect(new Set(seen).size, "two kinds share one icon").toBe(seen.length);
    // The absent rows carry them too.
  });

  test("an absent row (we hold none) has its icon as well", async () => {
    let html = "";
    await withApi(async () => {
      const inner = globalThis.fetch;
      globalThis.fetch = ((u: string) =>
        String(u).includes("/routes/services")
          ? Promise.resolve(json({
              groups: route.stages.map((s) => ({ lat: s.lat, lon: s.lon, services: [] })),
              radiusMetres: SERVICE_RADIUS_M, perKind: 1, returned: 0, truncated: false,
            }))
          : inner(u)) as typeof fetch;
      html = await renderAsyncComponent(
        RoutePage,
        { params: Promise.resolve({ slug: route.slug }) },
        { omit: [RouteMapEmbed] },
      );
      globalThis.fetch = inner;
    });
    for (const kind of SERVICE_KINDS) {
      expect(html.split(`data-testid="service-icon-${kind}"`).length - 1, kind).toBe(route.stages.length);
    }
  });
});
