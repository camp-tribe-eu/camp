/**
 * CAMP-443/2 і /4: одна картка «медіа зліва, назва, текст, лінка» і поява
 * розділів /guides. Усе читає ВІДДАНУ розмітку / справжній globals.css.
 *
 * 🔴 МУТАЦІЇ (прогнано 22.11.2026): у `region-tiles.tsx` винести
 * `image-wrapper` ПІСЛЯ `ct-rtile__header` → падає «медіа раніше за назву»;
 * у `media-row-css.ts` замінити `flex-direction:row` на `column` → падає
 * «розкладка рядком»; у globals.css прибрати правило `reduce` → падає «reduce».
 */
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { RegionTiles } from '@/components/region-tiles';
import { dotMap } from '@/lib/mini-map';
import { renderComponent } from './render-component';

const SRC = path.join(__dirname, '../../src');
const read = (rel: string) => readFileSync(path.join(SRC, rel), 'utf8');

const map = dotMap([
  { lat: 46.0, lon: 14.5 },
  { lat: 46.3, lon: 14.9 },
]);

test('картка регіону: медіа стоїть у DOM раніше за назву й лінку', () => {
  const html = renderComponent(RegionTiles, {
    country: 'si',
    regions: [{ region: 'Bled', slug: 'bled', spots: 3, iso: null }],
    art: new Map([['bled', map]]),
  });
  const media = html.indexOf('class="ct-rtile__image-wrapper"');
  const title = html.indexOf('class="ct-rtile__title"');
  const link = html.indexOf('class="ct-rtile__link"');
  expect(media, 'медіа немає в розмітці').toBeGreaterThan(-1);
  expect(media).toBeLessThan(title);
  expect(title).toBeLessThan(link);
});

test('розкладка рядком: спільне правило підключене до карток регіонів і кемпінгів', () => {
  const css = read('components/media-row-css.ts');
  expect(css).toMatch(/\.ct-rtile,\.ct-card__link\{flex-direction:row/);
  const html = renderComponent(RegionTiles, {
    country: 'si',
    regions: [{ region: 'Bled', slug: 'bled', spots: 3, iso: null }],
  });
  expect(html).toContain('.ct-rtile,.ct-card__link{flex-direction:row');
  expect(read('components/region-listing.tsx')).toContain('${MEDIA_ROW_CSS}');
});

test('/guides: розділи мають ct-reveal, а reduce вимикає рух', () => {
  const page = read('app/guides/page.tsx');
  expect(page.match(/<section className="mt-10 ct-reveal">/g)?.length).toBeGreaterThanOrEqual(2);
  const css = read('app/globals.css');
  expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\)\s*\{\s*@supports \(animation-timeline: view\(\)\)\s*\{\s*\.ct-reveal/);
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.ct-reveal\s*\{\s*animation: none/);
});
