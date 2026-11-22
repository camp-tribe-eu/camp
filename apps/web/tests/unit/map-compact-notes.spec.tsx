import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { WarningPanel } from '@/components/warning-panel';
import { WildfirePanel } from '@/components/wildfire-panel';
import { DISCLAIMER, OURS, warningState, type WarningFeed } from '@/lib/warnings';
import { wildfireNote, type WildfireState } from '@/lib/wildfires';
import { renderComponent } from './render-component';
import { visibleTextFolded } from './rendered-text';

// CAMP-441 (18): the layer notes on /map are folded into a native
// <details>. Every sentence stays in the HTML; what a licence requires
// (credit, links, the verbatim disclaimer) must be OUTSIDE the fold.
//
// 🔴 Read the rendered HTML, split at <details>. Mutation: move a credit
// into the <details> (or wrap the whole panel) and the "outside" checks fail.

const outside = (html: string) => html.replace(/<details[\s\S]*?<\/details>/g, '');

const FEED = JSON.parse(
  readFileSync(join(__dirname, '..', '..', 'src', 'data', 'wildfires.json'), 'utf8'),
) as { meta: Record<string, string> };

test('wildfire: nothing folds — authority note, "your call" and "not an all-clear" stay visible', () => {
  // The CEMS notice TEXT, the authority note (licence obligation) and the
  // gap sentence are read from the rendered page with closed <details>
  // counted as hidden. Mutation: fold any of them, wrap the panel in
  // <details>, or fold in every state — red.
  for (const [fires, inView] of [[[], 0], [[{}], null]] as const) {
    const state = { kind: 'fresh', meta: FEED.meta, fires } as unknown as WildfireState;
    const html = renderComponent(WildfirePanel, { state, on: true, inView });
    const seen = visibleTextFolded(html);
    expect(seen).toContain(FEED.meta.attribution);
    expect(seen).toContain(FEED.meta.authorityNote);
    expect(seen).toContain('where to drive is your call');
    if (fires.length === 0) expect(seen).toContain('not an all-clear');
    expect(seen).toContain('Read from Copernicus on');
    expect(outside(html)).toContain(`href="${FEED.meta.sourceUrl}"`);
    expect(outside(html)).toContain(`href="${FEED.meta.licenceUrl}"`);
    expect(html).not.toContain('<details');
  }
  expect(wildfireNote({ kind: 'fresh', meta: FEED.meta, fires: [] } as unknown as WildfireState, 0).tone).toBe('gap');
});

test('warnings: credit, link, disclaimer and the "your decision" line all stay visible', () => {
  const f: WarningFeed = {
    meta: { source: 'MeteoAlarm (EUMETNET)', sourceUrl: 'https://meteoalarm.org/', fetchedAt: '2026-10-06T11:59:00Z' },
    warnings: [],
  };
  const state = warningState(f, [], new Date('2026-10-06T12:00:00Z'));
  const seen = visibleTextFolded(renderComponent(WarningPanel, { state }));
  expect(seen).toContain(DISCLAIMER);
  expect(seen).toContain(OURS);
  expect(seen).toContain('www.meteoalarm.org');
});

test('closed <details> counts as hidden for the licence reader, an open one does not', () => {
  expect(visibleTextFolded('<p>a</p><details><summary>S</summary><p>b</p></details>')).toBe('a S');
  expect(visibleTextFolded('<details open=""><summary>S</summary><p>b</p></details>')).toBe('S b');
});
