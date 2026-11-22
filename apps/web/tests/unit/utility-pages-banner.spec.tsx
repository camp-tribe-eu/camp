import { expect, test } from '@playwright/test';
import PlanPage from '@/app/plan/page';
import SearchPage from '@/app/search/page';
import PackingPage from '@/app/tools/camper-packing-list/page';
import TripCostPage from '@/app/tools/camper-trip-cost/page';
import WinterPage from '@/app/camping/winter/page';
import { renderAsyncComponent } from './render-component';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeEntities, visibleText } from './rendered-text';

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
  { slug: 'plan', last: 'Also on the site', path: '/plan', render: () => renderAsyncComponent(PlanPage, undefined as never), more: 'plan-more' },
  { slug: 'search', last: 'Not looking for a campsite?', path: '/search', render: () => renderAsyncComponent(SearchPage, undefined as never), more: 'search-more' },
  { slug: 'camper-packing-list', last: 'Working out the budget too?', path: '/tools/camper-packing-list', render: () => renderAsyncComponent(PackingPage, undefined as never), more: 'packing-more' },
  { slug: 'camper-trip-cost', last: 'Looking for somewhere to put the van?', path: '/tools/camper-trip-cost', render: () => renderAsyncComponent(TripCostPage, undefined as never), more: 'trip-cost-more' },
  { slug: 'winter', last: 'Nothing recorded.', path: '/camping/winter', render: () => renderAsyncComponent(WinterPage, undefined as never), more: 'winter-more' },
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

type Mode = 'cms' | 'missing' | 'http500' | 'network';
const ROUTE_COUNT = 3;

function stub(raw: string, slug: string, mode: Mode, ticker: string): Response {
  const { pathname } = new URL(raw);
  if (pathname === `/pages/${slug}`) {
    if (mode === 'missing') return new Response('nf', { status: 404 });
    if (mode === 'http500') return new Response('boom', { status: 500 });
    if (mode === 'network') throw new TypeError('fetch failed');
    return json({
      slug, title: 'CMS title', metaTitle: null, metaDescription: 'CMS description.',
      bannerTicker: ticker, noindex: false, sections: slug === 'winter' ? WINTER_CMS : [],
    });
  }
  if (pathname === '/spots/summary') return json({ spots: 10, countries: 2, regions: 3 });
  if (pathname === '/spots/countries') return json([]);
  if (pathname === '/routes/content') return json({ routes: Array.from({ length: ROUTE_COUNT }, (_, i) => ({ slug: `r${i}` })) });
  if (pathname === '/spots/winter') return json({ radiusM: 10000, readAt: '2026-11-10', countries: [] });
  if (pathname.startsWith('/posts')) return json({ posts: [] });
  return new Response('not found', { status: 404 });
}

async function render(p: (typeof PAGES)[number], mode: Mode = 'cms', ticker = 'ZZTICK') {
  const real = globalThis.fetch;
  globalThis.fetch = ((u: string) => Promise.resolve().then(() => stub(String(u), p.slug, mode, ticker))) as typeof fetch;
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

const TOOLS = PAGES.filter((p) => p.slug !== 'winter');

for (const p of PAGES) {
  test(`🔴 ${p.path}: the banner is there, its ticker and its h1 are the CMS's words`, async () => {
    const html = await render(p);
    expect(html).toContain('class="ct-banner');
    expect(tickerOf(html)).toBe('ZZTICK');
    // The page's one h1 is inside the banner, and says the CMS title.
    expect((html.match(/<h1[\s>]/g) ?? []).length).toBe(1);
    expect(/<h1[^>]*class="[^"]*ct-banner__heading[^"]*"[^>]*>CMS title</.test(html)).toBe(true);
  });

  test(`🔴 ${p.path}: the next-step block is the LAST thing on the page and never points back at it`, async () => {
    const html = await render(p);
    const hrefs = funnelHrefs(html, p.more);
    expect(hrefs).toContain('/routes');
    expect(hrefs).toContain('/guides');
    expect(hrefs).not.toContain(p.path);
    // After the page's own last content, not under the banner.
    expect(visibleText(html).indexOf(p.last)).toBeGreaterThanOrEqual(0);
    const at = html.indexOf(`data-testid="${p.more}"`);
    expect(at).toBeGreaterThan(html.lastIndexOf(p.last));
    // …and the route count in the card is the count of the routes.
    expect(visibleText(html)).toContain('Three routes across Europe');
  });

  test(`🔴 ${p.path}: an API that answers 500, or not at all, does not take the page down`, async () => {
    for (const mode of ['http500', 'network'] as const) {
      if (p.slug === 'winter') continue; // winter has no page without its CMS row (404 by design)
      const html = await render(p, mode);
      expect(html, mode).toContain('class="ct-banner');
      const h1 = /<h1[^>]*>([^<]*)</.exec(html)?.[1];
      expect(h1, mode).toBeTruthy();
      expect(tickerOf(html), mode).toBe(decodeEntities(h1!).toUpperCase());
    }
  });
}

for (const p of TOOLS) {
  test(`🔴 ${p.path}: a TOOL page — compact banner, no banner paragraph, so the form stays on the first screen`, async () => {
    const html = await render(p);
    expect(/<section class="ct-banner ct-banner--compact/.test(html)).toBe(true);
    // The compact rules are in the delivered stylesheet and cancel the
    // theme's tall padding and minimum height.
    expect(html).toContain('.ct-banner--compact .ct-banner__slide{min-height:0}');
    expect(html).toMatch(/\.ct-banner--compact \.ct-banner__main\{padding:\d+px 16px 0/);
    // Tool pages carry the title and the ticker only (as the CMS row seeds).
    expect(html).not.toContain('class="ct-banner__description"');
  });
}

test('winter keeps its banner description from the CMS (the /tools pattern) and is not compact', async () => {
  const w = PAGES.find((p) => p.slug === 'winter')!;
  const html = await render(w);
  expect(html).toMatch(/class="ct-banner__description">CMS description\./);
  expect(html).not.toContain('ct-banner ct-banner--compact');
});

test('a page with no CMS row keeps its banner (ticker falls back to the title) instead of going down', async () => {
  for (const p of TOOLS) {
    const html = await render(p, 'missing');
    expect(html).toContain('class="ct-banner');
    const h1 = /<h1[^>]*>([^<]*)</.exec(html)?.[1];
    expect(h1).toBeTruthy();
    expect(tickerOf(html)).toBe(decodeEntities(h1!).toUpperCase());
  }
});

// 🔴 The seed is read from the migration's source, and each page's row must
// say what the page's code falls back to — a typo in a slug would seed a row
// no page ever reads.
test('🔴 the migration seeds one row per tool page: slug, title, ticker; nothing else', () => {
  const src = readFileSync(
    join(__dirname, '../../../api/src/migrations/1798080000000-SeedUtilityPagesBanners.ts'),
    'utf8',
  );
  const rows = [...src.matchAll(/slug:\s*'([^']+)',\s*title:\s*'([^']+)',\s*ticker:\s*'([^']+)'/g)].map((m) => ({
    slug: m[1], title: m[2], ticker: m[3],
  }));
  expect(rows).toEqual([
    { slug: 'plan', title: 'Trip planner', ticker: 'PLANNER' },
    { slug: 'search', title: 'Search', ticker: 'SEARCH' },
    { slug: 'camper-trip-cost', title: 'What does a camper trip cost?', ticker: 'TRIP COST' },
    { slug: 'camper-packing-list', title: 'Camper packing list', ticker: 'PACKING' },
  ]);
  // Every slug is the one its page reads, and the title is the page's own.
  for (const r of rows) {
    const page = readFileSync(
      join(__dirname, '../../src/app', r.slug === 'plan' || r.slug === 'search' ? r.slug : `tools/${r.slug}`, 'page.tsx'),
      'utf8',
    );
    expect(page, r.slug).toContain(`pageContent('${r.slug}')`);
    expect(page, r.slug).toContain(`'${r.title}'`);
    expect(r.ticker.length).toBeLessThanOrEqual(12);
  }
  // Fields no page reads are not seeded.
  expect(src).not.toMatch(/INSERT INTO pages[^`]*noindex/);
  expect(src).not.toMatch(/meta_description/);
});
