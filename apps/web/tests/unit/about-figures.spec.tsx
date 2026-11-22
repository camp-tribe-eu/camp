import { expect, test } from '@playwright/test';
import { AboutFigures } from '../../src/components/about-figures';
import { aboutFigures, buildAboutFigures } from '../../src/lib/about-figures';
import { SOURCES } from '../../src/lib/sources';
import { ROUTE_FIXTURE } from '../fixtures/route';
import { renderComponent } from './render-component';

// CAMP-445/6 — the /about figures come from the data, not from literals.

async function withApi(
  answers: Record<string, { status?: number; body: unknown }>,
  run: () => Promise<void>,
) {
  const real = globalThis.fetch;
  globalThis.fetch = ((url: string) => {
    const path = new URL(String(url)).pathname;
    const { status = 200, body } = answers[path] ?? { body: [] };
    return Promise.resolve(
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
    );
  }) as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = real;
  }
}

const served = (f: Awaited<ReturnType<typeof aboutFigures>>) =>
  renderComponent(AboutFigures, { figures: f });
const val = (html: string, key: string) =>
  html.match(new RegExp(`data-figure="${key}"[^>]*><dd[^>]*>([^<]*)<`))?.[1];

test.describe('about figures', () => {
  test('numbers in the served HTML are the numbers the sources answered', async () => {
    await withApi(
      {
        '/spots/summary': { body: { spots: 41234, countries: 99, regions: 7 } },
        '/spots/countries': { body: [{ country: 'fr', spots: 1 }, { country: 'de', spots: 1 }, { country: 'ax', spots: 1 }, { country: 'fi', spots: 1 }] },
        '/routes/content': { body: { routes: [ROUTE_FIXTURE, ROUTE_FIXTURE] } },
      },
      async () => {
        const html = served(await aboutFigures());
        expect(val(html, 'campsites')).toBe('41,234');
        // fr, de, fi — `ax` folds into fi; `summary.countries` (99) is NOT used
        expect(val(html, 'countries')).toBe('3');
        expect(val(html, 'routes')).toBe('2');
        expect(val(html, 'sources')).toBe(String(Object.keys(SOURCES).length));
      },
    );
  });

  test('an unavailable figure is left out, not printed as 0', async () => {
    await withApi(
      { '/spots/summary': { status: 500, body: {} }, '/routes/content': { status: 500, body: {} } },
      async () => {
        const html = served(await aboutFigures());
        expect(html).not.toContain('data-figure="campsites"');
        expect(html).not.toContain('data-figure="routes"');
        expect(html).not.toMatch(/>0</);
      },
    );
  });

  test('nothing at all renders nothing', () => {
    expect(served(buildAboutFigures({ campsites: 0, countryCodes: [], routes: 0, sources: 0 }))).toBe('');
  });
});
