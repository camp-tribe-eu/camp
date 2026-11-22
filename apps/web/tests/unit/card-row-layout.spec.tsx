/**
 * CAMP-443/2 і /4: одна картка «медіа зліва, назва, текст, лінка» (регіон і
 * кемпінг) та поява розділів /guides.
 *
 * Тести не шукають рядок у CSS, а ПРОХОДЯТЬ каскад: розбирають відданий
 * `<style>` на правила в порядку джерела з їхнім контекстом (@media,
 * @container) і рахують, яке значення виграє — останнє за порядком, бо
 * специфічність однакова. Розмітку читають із відданого HTML.
 *
 * 🔴 МУТАЦІЇ (прогнано, див. PR): MEDIA_ROW_CSS першим у файлі; додане
 * `flex-direction:column` після правила; медіа картки кемпінга після тексту;
 * безумовне `.ct-reveal{opacity:0}`; контейнерний запит замінений на безумовний.
 */
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import RegionListing from '@/components/region-listing';
import { RegionTiles } from '@/components/region-tiles';
import { dotMap } from '@/lib/mini-map';
import { renderAsyncComponent, renderComponent } from './render-component';

const SRC = path.join(__dirname, '../../src');

interface Rule { ctx: string[]; selectors: string[]; decls: Map<string, string> }

/** Плоский розбір CSS: правила в порядку джерела з ланцюжком at-правил. */
function parseCss(css: string): Rule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Rule[] = [];
  const stack: { prelude: string; at: boolean }[] = [];
  let buf = '';
  let body = '';
  let inBody = false;
  for (const ch of text) {
    if (ch === '{') {
      const prelude = buf.trim();
      buf = '';
      if (prelude.startsWith('@')) stack.push({ prelude: prelude.replace(/\s+/g, ' '), at: true });
      else { stack.push({ prelude, at: false }); inBody = true; body = ''; }
    } else if (ch === '}') {
      const top = stack.pop();
      if (top && !top.at && inBody) {
        const decls = new Map<string, string>();
        for (const d of body.split(';')) {
          const i = d.indexOf(':');
          if (i > 0) decls.set(d.slice(0, i).trim(), d.slice(i + 1).trim());
        }
        out.push({
          ctx: stack.filter((s) => s.at).map((s) => s.prelude),
          selectors: top.prelude.split(',').map((s) => s.trim()),
          decls,
        });
      }
      inBody = false;
      buf = '';
    } else if (inBody) body += ch;
    else buf += ch;
  }
  return out;
}

const CONTAINER = '@container (min-width:17rem)';

/** Виграшне значення властивості для селектора: останнє серед правил, чий контекст дозволений. */
function winner(rules: Rule[], selector: string, prop: string, ctxOk: (c: string[]) => boolean) {
  let v: string | undefined;
  for (const r of rules) {
    if (r.selectors.includes(selector) && ctxOk(r.ctx) && r.decls.has(prop)) v = r.decls.get(prop);
  }
  return v;
}
const noCtx = (c: string[]) => c.length === 0;
const inContainer = (c: string[]) => c.every((x) => x === CONTAINER) ; // без @container теж діє
const styleOf = (html: string) => [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const SPOTS = [{ slug: 'a', name: 'A', country: 'SI', region: 'Testland', type: 'free', amenities: {}, lat: 46.1, lon: 14.1 }];
async function campsiteHtml(): Promise<string> {
  const real = globalThis.fetch;
  globalThis.fetch = ((raw: string) =>
    Promise.resolve().then(() => {
      const p = new URL(String(raw)).pathname;
      if (p === '/spots/si/regions') return json([{ region: 'Testland', slug: 'testland', spots: 1, indexable: true }]);
      if (p === '/spots/map/region/si/testland')
        return json([{ lat: 46.1, lon: 14.1 }, { lat: 46.2, lon: 14.3 }].map((q) => ({ ...q, slug: 's', name: null, type: 'free', amenities: null, path: null })));
      if (p === '/spots/si/testland') return json({ region: 'Testland', total: 1, matched: 1, items: SPOTS });
      return json({});
    })) as typeof fetch;
  try {
    return await renderAsyncComponent(RegionListing, { country: 'si', region: 'testland', page: 1, searchParams: {} });
  } finally {
    globalThis.fetch = real;
  }
}
const regionHtml = () =>
  renderComponent(RegionTiles, {
    country: 'si',
    regions: [{ region: 'Bled', slug: 'bled', spots: 3, iso: null }],
    art: new Map([['bled', dotMap([{ lat: 46, lon: 14.5 }, { lat: 46.3, lon: 14.9 }])]]),
  });

const CARDS = [
  { name: 'регіон', html: regionHtml, link: 'ct-rtile', media: 'ct-rtile__image-wrapper', title: 'ct-rtile__title', body: 'ct-rtile__header', col: '.ct-rtiles__col' },
  { name: 'кемпінг', html: campsiteHtml, link: 'ct-card__link', media: 'ct-card__image', title: 'ct-card__title', body: 'ct-card__body', col: '.ct-card' },
] as const;

for (const c of CARDS) {
  test(`${c.name}: медіа раніше за назву в DOM`, async () => {
    const html = await c.html();
    const media = html.indexOf(`class="${c.media}"`);
    const title = html.indexOf(`class="${c.title}"`);
    expect(media, 'медіа немає в розмітці').toBeGreaterThan(-1);
    expect(media).toBeLessThan(title);
  });

  test(`${c.name}: каскад — вертикальна картка, рядком лише у контейнерному запиті`, async () => {
    const rules = parseCss(styleOf(await c.html()));
    const link = `.${c.link}`;
    const img = `.${c.media}`;
    // Контейнер задано на li, і він не залежить від запиту.
    expect(winner(rules, c.col, 'container-type', noCtx)).toBe('inline-size');
    // Без запиту — стара вертикальна картка.
    expect(winner(rules, link, 'flex-direction', noCtx)).toBe('column');
    // У запиті виграє рядок і зникає співвідношення сторін.
    expect(winner(rules, link, 'flex-direction', inContainer)).toBe('row');
    expect(winner(rules, img, 'padding-top', inContainer)).toBe('0');
    expect(winner(rules, `.${c.body}`, 'flex', inContainer)).toBe('1 1 0');
    // Ширина медіа — частка картки, текст лишає понад 60%.
    const w = winner(rules, img, 'width', inContainer)!;
    expect(w).toMatch(/^\d+%$/);
    expect(parseInt(w, 10)).toBeLessThanOrEqual(35);
  });
}

test('сітка щільності не змінена: картки кемпінгів 2 → 4, як на main', async () => {
  const rules = parseCss(styleOf(await campsiteHtml()));
  expect(winner(rules, '.ct-cards', 'grid-template-columns', noCtx)).toBe('repeat(2,minmax(0,1fr))');
  expect(winner(rules, '.ct-cards', 'grid-template-columns', (c) => c.every((x) => x.includes('768px')))).toBe('repeat(4,minmax(0,1fr))');
});

test('/guides: розділи мають ct-reveal; рух лише під no-preference + @supports; без видимості нижче 0.6', () => {
  const page = readFileSync(path.join(SRC, 'app/guides/page.tsx'), 'utf8');
  expect(page.match(/<section className="mt-10 ct-reveal">/g)?.length).toBeGreaterThanOrEqual(2);
  const rules = parseCss(readFileSync(path.join(SRC, 'app/globals.css'), 'utf8'));
  const reveal = rules.filter((r) => r.selectors.includes('.ct-reveal'));
  expect(reveal.length).toBeGreaterThan(0);
  for (const r of reveal) {
    // Жодного правила `.ct-reveal` поза no-preference і @supports.
    expect(r.ctx.join(' ')).toContain('(prefers-reduced-motion: no-preference)');
    expect(r.ctx.join(' ')).toContain('@supports (animation-timeline: view())');
    // Нічого не ховається у стані спокою.
    expect(r.decls.has('opacity')).toBe(false);
  }
  // Діапазон закінчується піксельним входом, а не часткою висоти розділу.
  expect(reveal.some((r) => /entry 0% entry \d+px/.test(r.decls.get('animation-range') ?? ''))).toBe(true);
  // Кадри: старт не нижче 0.6, кінець 1.
  const all = [...readFileSync(path.join(SRC, 'app/globals.css'), 'utf8').matchAll(/@keyframes ct-reveal\s*\{\s*from\s*\{([^}]*)\}\s*to\s*\{([^}]*)\}/g)];
  expect(all.length, 'немає @keyframes ct-reveal').toBeGreaterThan(0);
  // Діє ОСТАННЄ визначення: пізніше перекриває раніше.
  const kf = all[all.length - 1];
  expect(parseFloat(/opacity:\s*([\d.]+)/.exec(kf[1])![1])).toBeGreaterThanOrEqual(0.6);
  expect(parseFloat(/opacity:\s*([\d.]+)/.exec(kf[2])![1])).toBe(1);
});
