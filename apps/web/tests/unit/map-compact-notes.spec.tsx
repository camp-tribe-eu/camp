import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { WarningPanel } from '@/components/warning-panel';
import { WildfirePanel } from '@/components/wildfire-panel';
import { DISCLAIMER, OURS, warningState, type WarningFeed } from '@/lib/warnings';
import { wildfireNote, type WildfireState } from '@/lib/wildfires';
import { renderComponent } from './render-component';

// CAMP-441 (18): the layer notes on /map are folded into a native
// <details>. Every sentence stays in the HTML; what a licence requires
// (credit, links, the verbatim disclaimer) must be OUTSIDE the fold.
//
// 🔴 Read the rendered HTML, split at <details>. Mutation: move a credit
// into the <details> (or wrap the whole panel) and the "outside" checks fail.

const outside = (html: string) => html.replace(/<details[\s\S]*?<\/details>/g, '');
const inside = (html: string) => (html.match(/<details[\s\S]*?<\/details>/g) ?? []).join(' ');

const FEED = JSON.parse(
  readFileSync(join(__dirname, '..', '..', 'src', 'data', 'wildfires.json'), 'utf8'),
) as { meta: Record<string, string> };

test('wildfire: credit, licence link and CEMS notice stay visible; the explanation folds', () => {
  const state = { kind: 'fresh', meta: FEED.meta, fires: [] } as unknown as WildfireState;
  const html = renderComponent(WildfirePanel, { state, on: true, inView: null, compact: true });
  const out = outside(html);
  expect(inside(html)).toContain(wildfireNote(state, null).detail.slice(0, 30));
  expect(out).not.toContain(wildfireNote(state, null).detail.slice(0, 30));
  expect(out).toContain(`href="${FEED.meta.sourceUrl}"`);
  expect(out).toContain(`href="${FEED.meta.licenceUrl}"`);
  expect(out).toContain(`href="${FEED.meta.termsUrl.replace(/&/g, "&amp;")}"`);
  expect(out).toContain('Read from Copernicus on');
  // not compact: no fold at all
  expect(renderComponent(WildfirePanel, { state, on: true, inView: null })).not.toContain('<details');
});

test('warnings: source credit, meteoalarm link and clause 5.7 disclaimer stay visible', () => {
  const f: WarningFeed = {
    meta: { source: 'MeteoAlarm (EUMETNET)', sourceUrl: 'https://meteoalarm.org/', fetchedAt: '2026-10-06T11:59:00Z' },
    warnings: [],
  };
  const state = warningState(f, [], new Date('2026-10-06T12:00:00Z'));
  const html = renderComponent(WarningPanel, { state, compact: true });
  const out = outside(html);
  expect(out).toContain('data-testid="warnings-credit"');
  expect(out).toContain('href="https://www.meteoalarm.org');
  expect(out).toContain(DISCLAIMER);
  expect(inside(html)).toContain(OURS);
  expect(out).not.toContain(OURS);
  expect(renderComponent(WarningPanel, { state })).not.toContain('<details');
});
