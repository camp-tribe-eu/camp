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
          /\/routes\/content\/.+/.test(u) ? route : { routes: [route] },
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
            services: [],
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

  test("the index page gives every route card the route's own generated photo", async () => {
    let html = "";
    await withApi(async () => {
      html = await renderAsyncComponent(RoutesIndex, {});
    });
    expect(html).toContain(`src="/photos/route/${route.slug}.webp"`);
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

  test("every service row — found or absent — has its icon, one per kind", async () => {
    let html = "";
    await withApi(async () => {
      html = await renderAsyncComponent(
        RoutePage,
        { params: Promise.resolve({ slug: route.slug }) },
        { omit: [RouteMapEmbed] },
      );
    });
    for (const kind of SERVICE_KINDS) {
      const icons = html.split(`data-testid="service-icon-${kind}"`).length - 1;
      expect(icons, `${kind}: icons`).toBe(route.stages.length);
    }
    // Icon sits inside the term of its row and is an inline <svg>.
    const row = /<dt[^>]*>(?:(?!<\/dt>)[\s\S])*service-icon-fuel(?:(?!<\/dt>)[\s\S])*<svg[\s\S]*?<\/dt>/.exec(html);
    expect(row, "fuel icon is not inside a <dt> with an svg").not.toBeNull();
  });
});
