import { expect, test } from '@playwright/test';
import PlanPage from '@/app/plan/page';
import SearchPage from '@/app/search/page';
import PackingPage from '@/app/tools/camper-packing-list/page';
import TripCostPage from '@/app/tools/camper-trip-cost/page';
import WinterPage from '@/app/camping/winter/page';
import { renderAsyncComponent } from './render-component';
import { decodeEntities } from './rendered-text';

// CAMP-441 (review 8, 25, 29): the utility pages were "dry" — no banner with
// the ticker, no next-step cards. Each page is rendered to the HTML a reader
// is served; the CMS is a stub written HERE, with ticker words that exist in
// no source file, so a ticker in the HTML came through the CMS path.
//
// 🔴 What each test reads is a node of the rendered document: the ticker
// element, the `h1` inside the banner, the `href`s inside the funnel block.

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

const PAGES = [
  { slug: 'plan', path: '/plan', render: () => renderAsyncComponent(PlanPage, undefined as never), more: 'plan-more' },
  { slug: 'search', path: '/search', render: () => renderAsyncComponent(SearchPage, undefined as never), more: 'search-more' },
  { slug: 'camper-packing-list', path: '/tools/camper-packing-list', render: () => renderAsyncComponent(PackingPage, undefined as never), more: 'packing-more' },
  { slug: 'camper-trip-cost', path: '/tools/camper-trip-cost', render: () => renderAsyncComponent(TripCostPage, undefined as never), more: 'trip-cost-more' },
  { slug: 'winter', path: '/camping/winter', render: () => renderAsyncComponent(WinterPage, undefined as never), more: 'winter-more' },
] as const;

const WINTER_CMS = [
  ['intro', 'Intro', 'Cold months.'],
  ['countries', 'Open', '{{yes}} in {{countries}}, {{known}} of {{total}}.'],
  ['country-card', 'x', '{{yes}} ({{known}}/{{total}})'],
  ['region-link', 'x', '{{region}} {{yes}}/{{spots}}'],
  ['none', 'x', '{{count}} of {{countries}}: {{names}}.'],
  ['empty', 'x', 'Nothing recorded.'],
  ['pain', 'Short', 'Runs out.'],
  ['water', 'Taps', 't'], ['dump', 'Waste', 'd'], ['gas', 'LPG', 'g'],
  ['figure', 'x', '{{count}}/{{total}} {{km}}'],
  ['method', 'x', '{{km}} km.'], ['as-of', 'x', '{{readAt}}.'],
].map(([slot, heading, body]) => ({
  type: 'prose', variant: null, slot, heading, body, subheading: null,
  imageUrl: null, imageAlt: null, ctaHref: null, ctaLabel: null, items: [],
}));

function stub(raw: string, slug: string, cms: boolean, ticker: string): Response {
  const { pathname } = new URL(raw);
  if (pathname === `/pages/${slug}`) {
    if (!cms) return new Response('nf', { status: 404 });
    return json({
      slug, title: 'CMS title', metaTitle: null, metaDescription: 'CMS description.',
      bannerTicker: ticker, noindex: false, sections: slug === 'winter' ? WINTER_CMS : [],
    });
  }
  if (pathname === '/spots/summary') return json({ spots: 10, countries: 2, regions: 3 });
  if (pathname === '/spots/countries') return json([]);
  if (pathname === '/routes/content') return json({ routes: [{ slug: 'r' }] });
  if (pathname === '/spots/winter') return json({ radiusM: 10000, readAt: '2026-11-10', countries: [] });
  if (pathname.startsWith('/posts')) return json({ posts: [] });
  return new Response('not found', { status: 404 });
}

async function render(p: (typeof PAGES)[number], cms = true, ticker = 'ZZTICK') {
  const real = globalThis.fetch;
  globalThis.fetch = ((u: string) => Promise.resolve().then(() => stub(String(u), p.slug, cms, ticker))) as typeof fetch;
  try {
    return await p.render();
  } finally {
    globalThis.fetch = real;
  }
}

/** The text of the ticker element, read from the rendered document. */
const tickerOf = (html: string) =>
  /class="ct-banner__ticker-item">([^<]*)</.exec(html)?.[1] ?? null;

/** The hrefs inside the funnel block (`data-testid=…`), through to its end. */
const funnelHrefs = (html: string, testId: string): string[] => {
  const at = html.indexOf(`data-testid="${testId}"`);
  if (at < 0) return [];
  const rest = html.slice(at);
  return [...rest.matchAll(/href="([^"]+)"/g)].map((m) => decodeEntities(m[1]));
};

for (const p of PAGES) {
  test(`🔴 ${p.path}: the banner is there and its ticker is the CMS's word`, async () => {
    const html = await render(p);
    expect(html).toContain('class="ct-banner');
    expect(tickerOf(html)).toBe('ZZTICK');
    // The page's one h1 is inside the banner, not a second one beside it.
    expect((html.match(/<h1[\s>]/g) ?? []).length).toBe(1);
    expect(/<h1[^>]*class="[^"]*ct-banner__heading/.test(html)).toBe(true);
  });

  test(`🔴 ${p.path}: the next-step block is at the bottom and never points back at the page`, async () => {
    const html = await render(p);
    const hrefs = funnelHrefs(html, p.more);
    expect(hrefs).toContain('/routes');
    expect(hrefs).toContain('/guides');
    expect(hrefs).not.toContain(p.path);
    // At the bottom: nothing but the block after the banner-free tail.
    expect(html.indexOf(`data-testid="${p.more}"`)).toBeGreaterThan(html.indexOf('ct-banner'));
  });
}

test('a page with no CMS row keeps its banner (ticker falls back to the title) instead of going down', async () => {
  for (const p of PAGES.filter((x) => x.slug !== 'winter')) {
    const html = await render(p, false);
    expect(html).toContain('class="ct-banner');
    const h1 = /<h1[^>]*>([^<]*)</.exec(html)?.[1];
    expect(h1).toBeTruthy();
    expect(tickerOf(html)).toBe(decodeEntities(h1!).toUpperCase());
  }
});
