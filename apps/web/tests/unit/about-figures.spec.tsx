import { expect, test } from '@playwright/test';
import { AboutFigures } from '../../src/components/about-figures';
import { aboutFigures, buildAboutFigures } from '../../src/lib/about-figures';
import About from '../../src/app/about/page';
import { ROUTE_FIXTURE } from '../fixtures/route';
import { renderAsyncComponent, renderComponent } from './render-component';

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
  html.match(new RegExp(`data-figure="${key}"[^>]*>[\\s\\S]*?<dd[^>]*>([^<]*)<`))?.[1];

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
        // `getCountries` already folds `ax` into fi; `summary.countries`
        // (99) is not the answer
        expect(val(html, 'countries')).toBe('3');
        expect(val(html, 'routes')).toBe('2');
        expect(html).not.toContain('data-figure="sources"');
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

  test('countries count member states, not codes (ax is Finland)', () => {
    const f = buildAboutFigures({ campsites: 1, countryCodes: ['fr', 'de', 'ax', 'fi'], routes: 1 });
    expect(f.find((x) => x.key === 'countries')?.value).toBe(3);
  });

  test('nothing at all renders nothing', () => {
    expect(served(buildAboutFigures({ campsites: 0, countryCodes: [], routes: 0 }))).toBe('');
  });

  // The /about PAGE, not just its component: the strip must be on it.
  test('the /about page serves the strip with the live numbers', async () => {
    await withApi(
      {
        '/pages/about': { body: { slug: 'about', title: 'About', metaTitle: null, metaDescription: 'Meta', noindex: false, sections: [] } },
        '/spots/summary': { body: { spots: 41234, countries: 99, regions: 7 } },
        '/spots/countries': { body: [{ country: 'fr', spots: 1 }, { country: 'de', spots: 1 }] },
        '/routes/content': { body: { routes: [ROUTE_FIXTURE] } },
      },
      async () => {
        const html = await renderAsyncComponent(About, {});
        expect(html).toContain('data-testid="about-figures"');
        expect(val(html, 'campsites')).toBe('41,234');
        expect(val(html, 'countries')).toBe('2');
        expect(val(html, 'routes')).toBe('1');
      },
    );
  });

  test('dt comes before dd in every figure (valid <dl>)', () => {
    const html = served(buildAboutFigures({ campsites: 5, countryCodes: ['fr'], routes: 1 }));
    for (const m of html.matchAll(/<div[^>]*data-figure[^>]*>([\s\S]*?)<\/div>/g))
      expect(m[1].indexOf('<dt')).toBeLessThan(m[1].indexOf('<dd'));
  });
});
