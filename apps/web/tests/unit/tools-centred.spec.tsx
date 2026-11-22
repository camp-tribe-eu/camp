import { expect, test } from '@playwright/test';
import FuelPriceTable from '@/components/fuel-price-table';
import CountryTripCostPage from '@/app/tools/camper-trip-cost/[country]/page';
import TripCostPage from '@/app/tools/camper-trip-cost/page';
import PackingListPage from '@/app/tools/camper-packing-list/page';
import { renderAsyncComponent, renderComponent } from './render-component';

// CAMP-442 (24, 28, 30) — read the HTML a reader is served, not the classes
// in the source: the centring class must sit on the element that holds the
// text or the table, and the cards must be the shared FeatureRow with the
// icon on the left.

async function countryHtml(): Promise<string> {
  const real = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response('[]', { status: 200 })) as typeof fetch;
  try {
    return await renderAsyncComponent(CountryTripCostPage, {
      params: Promise.resolve({ country: 'de' }),
    });
  } finally {
    globalThis.fetch = real;
  }
}

const classes = (tag: string) => /class="([^"]*)"/.exec(tag)?.[1] ?? '';
const isCentred = (tag: string) =>
  /\bmx-auto\b/.test(classes(tag)) && /\bmax-w-read\b/.test(classes(tag));
const openTags = (html: string) => [...html.matchAll(/<[a-z][a-z0-9]*\b[^>]*>/g)].map((m) => m[0]);

// The one rule for the three tool pages: breadcrumbs, h1, intro paragraphs,
// section h2s, the FAQ heading and the table caption sit in the centred
// reading column. Elements are found by iterating the rendered HTML, so a
// new paragraph or heading that forgets the class fails too.
function checkPage(name: string, html: string, floor: { h1: number; crumbs: number; heads: number; reads: number; captions: number }) {
  const tags = openTags(html);
  const h1 = tags.filter((t) => t.startsWith('<h1'));
  const crumbs = tags.filter((t) => /^<nav[^>]*aria-label="Breadcrumb"/.test(t));
  const heads = tags.filter((t) => /^<h2[^>]*\bid="[a-z-]*-heading"/.test(t));
  const captions = tags.filter((t) => t.startsWith('<caption'));
  // every element given the reading measure must also be centred
  const reads = tags.filter((t) => /\bmax-w-read\b/.test(classes(t)));
  expect(h1.length, `${name}: h1`).toBe(floor.h1);
  expect(crumbs.length, `${name}: breadcrumbs`).toBe(floor.crumbs);
  expect(heads.length, `${name}: section h2s`).toBeGreaterThanOrEqual(floor.heads);
  expect(reads.length, `${name}: reading-measure blocks`).toBeGreaterThanOrEqual(floor.reads);
  expect(captions.length, `${name}: captions`).toBe(floor.captions);
  for (const t of [...h1, ...crumbs, ...heads, ...captions, ...reads])
    expect(isCentred(t), `${name}: not centred: ${t.slice(0, 90)}`).toBe(true);
  // the wide blocks stay full container width
  for (const t of tags.filter((t) => /aria-label="Where to go next"/.test(t)))
    expect(classes(t), `${name}: cards must not be narrowed`).not.toMatch(/max-w-/);
}

test('442/24+28: country page — every heading, crumb, paragraph and caption is centred', async () => {
  checkPage('country', await countryHtml(), { h1: 1, crumbs: 1, heads: 2, reads: 8, captions: 1 });
});

test('442/24+28: index page — same rule, FAQ heading and notice included', () => {
  const html = renderComponent(TripCostPage as never, {});
  checkPage('index', html, { h1: 1, crumbs: 0, heads: 2, reads: 5, captions: 1 });
  expect(html).toContain('id="faq-heading"');
});

test('442/24+28: packing list — h1, intro and the "not on this list" block are centred', () => {
  checkPage('packing', renderComponent(PackingListPage as never, {}), { h1: 1, crumbs: 0, heads: 0, reads: 2, captions: 0 });
});

test('442/24: the price table wrapper is the centred reading column', () => {
  const html = renderComponent(FuelPriceTable, {});
  const wrap = openTags(html).find((t) => /overflow-x-auto/.test(t))!;
  expect(isCentred(wrap)).toBe(true);
  expect(html).toContain('<table');
});

test('442/30: next-step links are shared cards, icon left, on all three tool pages', async () => {
  const country = await countryHtml();
  const cost = renderComponent(TripCostPage as never, {});
  const pack = renderComponent(PackingListPage as never, {});
  for (const [name, html] of [
    ['country', country],
    ['cost', cost],
    ['packing', pack],
  ] as const) {
    const list = classes(openTags(html).find((t) => /^<ul[^>]*data-testid="next-steps"/.test(t)) ?? '');
    expect(list, `${name}: no card list`).toContain('ct-feat--icon-left');
    expect(html, `${name}: card link`).toContain('class="ct-feat__link"');
  }
});
