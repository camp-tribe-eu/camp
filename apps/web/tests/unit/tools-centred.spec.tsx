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

const CENTRED = /\bmx-auto\b[^"]*\bmax-w-read\b|\bmax-w-read\b[^"]*\bmx-auto\b/;

function classOf(html: string, open: RegExp): string {
  const m = open.exec(html);
  expect(m, `element not found: ${open}`).not.toBeNull();
  const tag = html.slice(m!.index, html.indexOf('>', m!.index));
  return /class="([^"]*)"/.exec(tag)?.[1] ?? '';
}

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

test('442/24: the price table sits in a centred reading column', () => {
  const html = renderComponent(FuelPriceTable, {});
  const wrap = classOf(html, /<div[^>]*overflow-x-auto/);
  expect(wrap).toMatch(CENTRED);
  expect(html).toContain('<table');
});

test('442/28: country page — intro, border heading and table are centred, wide list stays', async () => {
  const html = await countryHtml();
  expect(classOf(html, /<h1\b/)).toMatch(CENTRED);
  expect(classOf(html, /<p[^>]*>Diesel in Germany/)).toMatch(CENTRED);
  expect(classOf(html, /<h2 id="borders-heading"/)).toMatch(CENTRED);
  expect(classOf(html, /<div[^>]*overflow-x-auto/)).toMatch(CENTRED);
  // the border list is the narrow, centred variant already
  expect(classOf(html, /<ul[^>]*mx-auto max-w-narrow/)).toMatch(/max-w-narrow/);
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
    const list = classOf(html, /<ul[^>]*data-testid="next-steps"/);
    expect(list, `${name}: no card list`).toContain('ct-feat--icon-left');
    expect(html, `${name}: card link`).toContain('class="ct-feat__link"');
  }
});
