#!/usr/bin/env node
// CAMP-534: чи в збірці є прокатна компанія, яка не давала згоди?
//
//   node scripts/ci/check-provider-consent.mjs --expect public
//   node scripts/ci/check-provider-consent.mjs --expect closed
//   node scripts/ci/check-provider-consent.mjs --self-test
//
// Рішення власника: поки сайт закритий, показуємо всі 36 компаній; у
// ПУБЛІЧНОМУ режимі — лише тих, хто дав згоду (`consent_at` не порожнє).
// Фільтр живе в `mayShowProvider` (apps/web/src/lib/rental-providers.ts);
// цей сторож не вірить йому на слово, а читає ЗІБРАНЕ.
//
// 🔴 Режим передається аргументом, а не читається зі збірки — за тією ж
// філософією, що й `scripts/seo/check-indexing.mjs`: сторож, який питає
// збірку, у якому вона режимі, і погоджується з нею, нічого не ловить.
//
// Що саме порівнюється:
//   дані  — `GET /rental/providers` (або файл `--data`): хто є і в кого
//           `consentAt`. Це ті самі дані, з якими йшла збірка.
//   вихід — усі файли в `--dir` (за замовчуванням apps/web/.next/server/app):
//           сторінка компанії `camper-rental/providers/<slug>.html` або
//           будь-яке посилання `/camper-rental/providers/<slug>` чи
//           `"slug":"<slug>"` у каталозі, `llms.txt`, розмітці.
//
// 🔴 ЗНАМЕННИК ДРУКУЄТЬСЯ ЗАВЖДИ: «shown N of T, without consent M». Зелене
// «нічого не знайдено» без T не відрізняється від «нікуди не ходив».
//
// 🔴 Порожнє не є зеленим: нема даних, нема каталогу в збірці, нема поля
// `consentAt` у відповіді — це збій, а не «0 порушень».
//
// 🔴 `closed`: сторож вимагає, щоб показано було ВСІХ. Компанія, схована в
// закритому режимі, — теж дефект (власник просив бачити всі 36).
//
// Токен збірки (`API_BUILD_TOKEN`) береться зі змінної середовища й не
// друкується.

import { existsSync, readFileSync, readdirSync, statSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const TEXT = /\.(html|body|txt|rsc|json|xml|md)$/i;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (TEXT.test(name)) out.push(p);
  }
  return out;
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Де в `files` ({відносний шлях: текст}) зустрічається компанія. */
export function whereShown(slug, files) {
  const link = new RegExp(`/camper-rental/providers/${esc(slug)}(?![A-Za-z0-9_-])`);
  const payload = new RegExp(`"slug"\\s*:\\s*"${esc(slug)}"`);
  const hits = [];
  for (const [rel, text] of Object.entries(files)) {
    const asPage = rel.replace(/\\/g, '/').match(/(?:^|\/)camper-rental\/providers\/([^/]+)\.(?:html|rsc|body)$/);
    if (asPage && asPage[1] === slug) hits.push(rel);
    else if (link.test(text) || payload.test(text)) hits.push(rel);
  }
  return hits;
}

/**
 * Чиста перевірка. Повертає { shown, total, withoutConsent, errors }.
 * `files` — {шлях: текст}; `providers` — рядки API.
 */
export function evaluate({ expect, providers, files }) {
  const errors = [];
  if (!Array.isArray(providers) || providers.length === 0) {
    errors.push('дані про компанії порожні: нічого порівнювати, а «0 порушень» без даних нічого не означає');
    return { shown: 0, total: 0, withoutConsent: 0, errors };
  }
  const paths = Object.keys(files).map((p) => p.replace(/\\/g, '/'));
  if (!paths.some((p) => /(?:^|\/)camper-rental\/providers\.(?:html|body)$/.test(p))) {
    errors.push('у збірці немає каталогу camper-rental/providers — це не та тека або збірка не відбулась');
  }
  const noField = providers.filter((p) => !('consentAt' in p)).map((p) => p.slug);
  if (noField.length) {
    errors.push(`API не віддає consentAt (${noField.length} компаній): судити про згоду нема з чого`);
  }

  const total = providers.length;
  const hasConsent = (p) => typeof p.consentAt === 'string' && p.consentAt.trim() !== '';
  const withoutConsent = providers.filter((p) => !hasConsent(p)).length;
  const shownRows = providers.filter((p) => whereShown(p.slug, files).length > 0);
  const shown = shownRows.length;

  if (expect === 'public') {
    for (const p of shownRows) {
      if (!hasConsent(p)) {
        errors.push(`${p.slug}: опублікована без згоди (${whereShown(p.slug, files).slice(0, 3).join(', ')})`);
      }
    }
  } else {
    for (const p of providers) {
      if (!shownRows.includes(p)) errors.push(`${p.slug}: у закритому режимі мала бути показана, а її немає`);
    }
  }
  return { shown, total, withoutConsent, errors };
}

function readTree(dir) {
  const files = {};
  for (const p of walk(dir)) files[path.relative(dir, p)] = readFileSync(p, 'utf8');
  return files;
}

async function loadProviders(dataPath) {
  if (dataPath) return JSON.parse(readFileSync(dataPath, 'utf8'));
  const base = process.env.API_BASE_URL;
  if (!base) {
    console.error('Немає ні --data, ні API_BASE_URL: дані про компанії брати нізвідки.');
    process.exit(2);
  }
  const token = process.env.API_BUILD_TOKEN;
  const res = await fetch(`${base}/rental/providers`, {
    headers: token ? { 'x-build-token': token } : {},
  });
  if (!res.ok) {
    console.error(`GET /rental/providers → ${res.status}`);
    process.exit(2);
  }
  return res.json();
}

function selfTest() {
  const tmp = mkdtempSync(path.join(tmpdir(), 'provider-consent-'));
  const P = [
    { slug: 'ok-rent', consentAt: '2026-11-20' },
    { slug: 'silent-rent', consentAt: null },
  ];
  const base = {
    'camper-rental/providers.html': '<a href="/camper-rental/providers/ok-rent">Ok</a>',
    'camper-rental/providers/ok-rent.html': '<h1>Ok</h1>',
  };
  const cases = [
    ['public, чисто', { expect: 'public', providers: P, files: base }, 0, /shown 1 of 2, without consent 1/],
    ['public, витік сторінки', { expect: 'public', providers: P, files: { ...base, 'camper-rental/providers/silent-rent.html': 'x' } }, 1, /silent-rent/],
    ['public, витік у каталозі', { expect: 'public', providers: P, files: { ...base, 'camper-rental/providers.html': '<a href="/camper-rental/providers/silent-rent">S</a>' } }, 1, /silent-rent/],
    ['public, витік у llms.txt', { expect: 'public', providers: P, files: { ...base, 'llms.txt.body': '- [S](https://x.test/camper-rental/providers/silent-rent)' } }, 1, /silent-rent/],
    ['public, витік у розмітці', { expect: 'public', providers: P, files: { ...base, 'camper-rental/providers.html': '{"slug":"silent-rent"}' } }, 1, /silent-rent/],
    ['public, slug-префікс не плутається', { expect: 'public', providers: [{ slug: 'ok', consentAt: null }, { slug: 'ok-rent', consentAt: '2026-11-20' }], files: base }, 0, /shown 1 of 2/],
    ['public, API без consentAt', { expect: 'public', providers: [{ slug: 'ok-rent' }], files: base }, 1, /consentAt/],
    ['public, збірки немає', { expect: 'public', providers: P, files: {} }, 1, /каталогу/],
    ['public, даних немає', { expect: 'public', providers: [], files: base }, 1, /порожні/],
    ['closed, усіх показано', { expect: 'closed', providers: P, files: { ...base, 'camper-rental/providers/silent-rent.html': 'x' } }, 0, /shown 2 of 2/],
    ['closed, одну сховано', { expect: 'closed', providers: P, files: base }, 1, /silent-rent/],
  ];
  let bad = 0;
  for (const [name, input, wantErrors, re] of cases) {
    const r = evaluate(input);
    const line = `shown ${r.shown} of ${r.total}, without consent ${r.withoutConsent}`;
    const ok = (wantErrors === 0 ? r.errors.length === 0 : r.errors.length > 0) && re.test(`${line}\n${r.errors.join('\n')}`);
    if (!ok) {
      bad += 1;
      console.error(`  ✗ ${name}: errors=${JSON.stringify(r.errors)} ${line}`);
    } else console.log(`  ✓ ${name} — ${line}`);
  }
  // Справжнє читання з диска, а не лише чиста функція.
  mkdirSync(path.join(tmp, 'camper-rental/providers'), { recursive: true });
  writeFileSync(path.join(tmp, 'camper-rental/providers.html'), base['camper-rental/providers.html']);
  writeFileSync(path.join(tmp, 'camper-rental/providers/silent-rent.html'), 'x');
  const disk = evaluate({ expect: 'public', providers: P, files: readTree(tmp) });
  if (!disk.errors.some((e) => /silent-rent/.test(e))) {
    bad += 1;
    console.error('  ✗ читання з диска не побачило витоку');
  } else console.log('  ✓ читання з диска бачить витік');
  rmSync(tmp, { recursive: true, force: true });
  const total = cases.length + 1;
  if (bad) {
    console.error(`check-provider-consent self-test: ${bad} of ${total} FAILED`);
    process.exit(1);
  }
  console.log(`check-provider-consent self-test: ${total} cases ok`);
}

async function main() {
  const args = process.argv.slice(2);
  const val = (f) => {
    const i = args.indexOf(f);
    return i >= 0 ? args[i + 1] : undefined;
  };
  if (args.includes('--self-test')) return selfTest();
  const expect = val('--expect');
  if (expect !== 'public' && expect !== 'closed') {
    console.error('Usage: check-provider-consent.mjs --expect public|closed [--dir D] [--data F] | --self-test\n\nРежим називається, а не виводиться зі збірки.');
    process.exit(2);
  }
  const dir = val('--dir') ?? 'apps/web/.next/server/app';
  if (!existsSync(dir)) {
    console.error(`Немає теки збірки: ${dir}`);
    process.exit(2);
  }
  const providers = await loadProviders(val('--data'));
  const r = evaluate({ expect, providers, files: readTree(dir) });
  console.log(`check-provider-consent (${expect}): shown ${r.shown} of ${r.total}, without consent ${r.withoutConsent}`);
  if (r.errors.length) {
    for (const e of r.errors) console.error(`  ✗ ${e}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
