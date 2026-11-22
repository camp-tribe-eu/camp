import { expect, test } from '@playwright/test';

import type { SuggestOutcome } from '@/lib/place-source';
import { SUGGEST_DEBOUNCE_MS, createSuggester } from '@/lib/suggest-scheduler';

// CAMP-441/15 — коли поле пошуку головної питає сервер. Кожен тест рахує
// ЗАПИТИ, які дійшли до «мережі» (fetcher), а не стан компонента.

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const FOUND: SuggestOutcome = { status: 'found', places: [] };

function rig(respond: (q: string, signal: AbortSignal) => Promise<SuggestOutcome> = async () => FOUND) {
  const calls: string[] = [];
  const signals: AbortSignal[] = [];
  const results: Array<[string, SuggestOutcome | null]> = [];
  const s = createSuggester(
    (q, signal) => {
      calls.push(q);
      signals.push(signal);
      return respond(q, signal);
    },
    (q, o) => results.push([q, o]),
  );
  return { s, calls, signals, results };
}

test.describe('🔴 підказки: debounce, мінімум літер, застарілі відповіді', () => {
  test('кілька натисків поспіль — один запит, і не раніше за debounce', async () => {
    const { s, calls } = rig();
    s.type('Ant');
    await sleep(SUGGEST_DEBOUNCE_MS / 3);
    s.type('Antw');
    await sleep(SUGGEST_DEBOUNCE_MS / 3);
    s.type('Antwe');
    expect(calls, 'запит пішов до закінчення debounce').toEqual([]);
    await sleep(SUGGEST_DEBOUNCE_MS + 100);
    expect(calls).toEqual(['Antwe']);
    s.dispose();
  });

  test('debounce не коротший за 250 мс', () => {
    expect(SUGGEST_DEBOUNCE_MS).toBeGreaterThanOrEqual(250);
  });

  test('закороткий рядок не питає сервер зовсім і скидає список', async () => {
    const { s, calls, results } = rig();
    // Літерали, а не константа: API (`MIN_QUERY` = 3) відхиляє коротше 400-ю.
    const short = 'an';
    s.type(short);
    await sleep(SUGGEST_DEBOUNCE_MS + 100);
    expect(calls).toEqual([]);
    expect(results).toEqual([[short, null]]);
    s.type('ant');
    await sleep(SUGGEST_DEBOUNCE_MS + 100);
    expect(calls).toHaveLength(1);
    s.dispose();
  });

  test('пробіли не рахуються літерами', async () => {
    const { s, calls } = rig();
    s.type('  a  ');
    await sleep(SUGGEST_DEBOUNCE_MS + 100);
    expect(calls).toEqual([]);
    s.dispose();
  });

  test('запит, що летить, переривається новим; його відповідь відкидається', async () => {
    let release!: (o: SuggestOutcome) => void;
    const slow = new Promise<SuggestOutcome>((r) => (release = r));
    const { s, calls, signals, results } = rig((q) => (q === 'Ant' ? slow : Promise.resolve(FOUND)));
    s.type('Ant');
    await sleep(SUGGEST_DEBOUNCE_MS + 100);
    expect(calls).toEqual(['Ant']);
    s.type('Antw');
    expect(signals[0].aborted, 'старий запит не перервано').toBe(true);
    release({ status: 'none' });
    await sleep(SUGGEST_DEBOUNCE_MS + 100);
    expect(calls).toEqual(['Ant', 'Antw']);
    expect(results.map(([q]) => q), 'відповідь на застарілий запит потрапила в список').toEqual(['Antw']);
    s.dispose();
  });
});

test('🔴 searchablePlaces: село/місто з API не проходить, кемпінг проходить', async () => {
  const { searchablePlaces } = await import('@/lib/suggest-scheduler');
  const p = (kind: string, name: string) =>
    ({ kind, name, country: 'es', lat: 1, lon: 1, label: name }) as never;
  expect(searchablePlaces([p('village', 'V'), p('city', 'C'), p('region', 'R'), p('campsite', 'K')]).map((x) => x.name)).toEqual(['K']);
});
