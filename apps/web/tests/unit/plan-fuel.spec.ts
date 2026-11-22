import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

import PlanForm from '@/components/plan-form';
import { PlanOutcomePanel } from '@/components/plan-view';
import { longDate } from '@/lib/fuel';
import {
  checkDraft,
  EMPTY_DRAFT,
  EMPTY_VEHICLE,
  initialState,
  planReducer,
  type ChosenPlace,
  type PlanDraft,
  type PlanOutcome,
  type PlanRun,
  type TripRequest,
} from '@/lib/plan';
import { fuelAnswer } from '@/lib/plan-fuel';
import { decodeShare, draftFromUnknown, encodeShare, snapshotOf } from '@/lib/plan-save';
import { readPlan } from '@/lib/plan-source';
import { renderClient, renderComponent } from './render-component';
import { visibleText } from './rendered-text';

// CAMP-442 (442/9, 442/16, 442/17, 442/20) — пальне на плані, липка форма й посилання.
//
// 🔴 ОЧІКУВАНІ ЦІНИ ЧИТАЮТЬСЯ З ФАЙЛА ДАНИХ НАПРЯМУ, а не через `priceFor`:
// тест, що бере ціну тією ж функцією, що й код, підтвердив би її ж помилку.
// Якщо код візьме не те джерело (середню замість країни, бензин замість дизеля),
// сума на сторінці розійдеться з сумою, порахованою тут із JSON.

const data = JSON.parse(
  readFileSync(path.join(__dirname, '..', '..', 'src', 'data', 'fuel-prices.json'), 'utf8'),
) as {
  bulletinDate: string;
  euAverage: { petrol: number; diesel: number };
  countries: Record<string, { name: string; petrol: number; diesel: number }>;
};

const captured = JSON.parse(readFileSync(path.join(__dirname, 'fixtures', 'plan-ok.json'), 'utf8')) as {
  status: number;
  body: unknown;
};
const PLAN = readPlan(captured.status, captured.body);
if (PLAN.status !== 'planned') throw new Error('fixture');
const LENGTH_KM = PLAN.plan.lengthM / 1000;

const place = (country: string, lat: number, lon: number, name: string): ChosenPlace => ({
  kind: 'town',
  name,
  country,
  lat,
  lon,
  label: `${name}, ${country}`,
});
const LYON = place('fr', 45.764, 4.8357, 'Lyon');
const NICE = place('fr', 43.7, 7.26, 'Nice');
const BCN = place('es', 41.3874, 2.1686, 'Barcelona');

const draftOf = (to: ChosenPlace, over: Partial<PlanDraft['vehicle']> = {}): PlanDraft => ({
  ...EMPTY_DRAFT,
  from: LYON.label,
  fromPlace: LYON,
  to: to.label,
  toPlace: to,
  days: '7',
  vehicle: { ...EMPTY_VEHICLE, ...over },
});
const tripOf = (draft: PlanDraft): TripRequest => {
  const r = checkDraft(draft);
  if (!r.ok) throw new Error(`fixture invalid: ${JSON.stringify(r.errors)}`);
  return r.trip;
};
const run = (trip: TripRequest, outcome: PlanOutcome = PLAN): PlanRun => ({
  phase: 'done',
  id: 1,
  request: trip,
  legs: trip.legs.map((leg) => ({ leg, outcome })),
});
const said = (trip: TripRequest, outcome?: PlanOutcome) =>
  visibleText(renderComponent(PlanOutcomePanel, { run: run(trip, outcome) }));
const eur = (n: number, d = 2) =>
  `€${n.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d })}`;

test.describe('кошторис пального на плані', () => {
  test('🔴 порожня витрата — жодної цифри і жодного блоку про пальне', () => {
    const trip = tripOf(draftOf(NICE, { fuel: 'diesel' }));
    expect(fuelAnswer(trip, (run(trip) as Extract<PlanRun, { phase: "done" }>).legs)).toEqual({
      status: 'not-asked',
    });
    const text = said(trip);
    expect(text).not.toContain('Fuel for this distance');
    expect(text).not.toContain('About €');
  });

  test('🔴 країна одна: ціна країни з бюлетеня, пальне й сума з JSON, а не з коду', () => {
    const trip = tripOf(draftOf(NICE, { fuel: 'diesel', consumption: '11,5' }));
    const price = data.countries.FR.diesel;
    const litres = Math.round(LENGTH_KM * 0.115 * 10) / 10;
    const cost = Math.round(LENGTH_KM * 0.115 * price * 100) / 100;
    const text = said(trip);
    expect(text).toContain(`About ${eur(cost)} in diesel: ${litres} litres`);
    expect(text).toContain(`at ${eur(price, 3)} a litre`);
    expect(text).toContain(`Price: ${data.countries.FR.name}, European Commission Weekly Oil Bulletin of ${longDate(data.bulletinDate)}`);
    expect(text).not.toContain('EU average');
  });

  test('🔴 бензин бере ціну бензину, а не дизеля', () => {
    const trip = tripOf(draftOf(NICE, { fuel: 'petrol', consumption: '10' }));
    const cost = Math.round(LENGTH_KM * 0.1 * data.countries.FR.petrol * 100) / 100;
    expect(said(trip)).toContain(`About ${eur(cost)} in petrol`);
  });

  test('🔴 місця в різних країнах: середня по ЄС, і так написано', () => {
    const trip = tripOf(draftOf(BCN, { fuel: 'diesel', consumption: '10' }));
    const cost = Math.round(LENGTH_KM * 0.1 * data.euAverage.diesel * 100) / 100;
    const text = said(trip);
    expect(text).toContain(`About ${eur(cost)} in diesel`);
    expect(text).toContain('Price: EU average,');
  });

  test('🔴 цифра чесно названа прямою: «in a straight line» і «the road is longer»', () => {
    const text = said(tripOf(draftOf(NICE, { fuel: 'diesel', consumption: '10' })));
    expect(text).toMatch(/litres over [\d,]+ km in a straight line, at/);
    expect(text).toContain('the road is longer and the real cost will be higher');
  });

  test('🔴 витрата є, пального не обрано — сказано, чого бракує, цифри немає', () => {
    const text = said(tripOf(draftOf(NICE, { consumption: '10' })));
    expect(text).toContain('Choose a fuel type in the form to see a fuel cost.');
    expect(text).not.toContain('About €');
  });

  test('🔴 перегін без плану — неповну відстань не множимо', () => {
    const text = said(tripOf(draftOf(NICE, { fuel: 'diesel', consumption: '10' })), { status: 'throttled' });
    expect(text).toContain('so there is no fuel cost');
    expect(text).not.toContain('About €');
  });
});

test.describe('витрата: перевірка й стан', () => {
  const errors = (consumption: string) => {
    const r = checkDraft(draftOf(NICE, { consumption }));
    return r.ok ? {} : r.errors;
  };
  test('межі 1…40, кома й крапка, порожнє без помилки', () => {
    expect(errors('')).toEqual({});
    expect(errors('1')).toEqual({});
    expect(errors('40')).toEqual({});
    expect(errors('12,5')).toEqual({});
    for (const bad of ['0.5', '41', 'abc', '-3', '1e1']) {
      expect(errors(bad).consumption, bad).toContain('litres per 100 km between 1 and 40');
    }
  });
  test('редюсер: поле і тип пального потрапляють у чернетку', () => {
    let s = planReducer(initialState(), { type: 'edit', field: 'consumption', value: '9' });
    s = planReducer(s, { type: 'fuel-type', value: 'petrol' });
    expect(s.draft.vehicle).toMatchObject({ consumption: '9', fuel: 'petrol' });
  });
});

test.describe('посилання несе витрату й пальне', () => {
  test('🔴 кругом: форма → посилання → форма, поле в поле', () => {
    const d = draftOf(NICE, { type: 'motorhome', consumption: '11.5', fuel: 'diesel' });
    const back = decodeShare(`#${encodeShare(d)}`);
    expect(back).not.toBeNull();
    expect(back!.vehicle).toEqual(d.vehicle);
    expect(back!.from).toBe(d.from);
    expect(back!.days).toBe('7');
  });
  test('старе посилання з чотирма значеннями авто й далі відкривається, з порожніми новими полями', () => {
    const snap = snapshotOf(draftOf(NICE)) as Record<string, unknown>;
    const old = { ...snap, ve: ['', '', '', ''] };
    const d = draftFromUnknown(old);
    expect(d?.vehicle).toEqual(EMPTY_VEHICLE);
  });
  test('пальне поза переліком (LPG) — відмова, а не напівправильна чернетка', () => {
    const snap = snapshotOf(draftOf(NICE)) as Record<string, unknown>;
    expect(draftFromUnknown({ ...snap, ve: ['', '', '', '', '10', 'lpg'] })).toBeNull();
  });
});

test.describe('липка форма', () => {
  test('🔴 липка й двоколонкова лише від xl (1200 px, де шапка стає горизонтальною), нижче — звичайний потік', () => {
    const html = renderClient(PlanForm, {});
    const tag = /<div[^>]*data-testid="plan-sticky"[^>]*>/.exec(html);
    expect(tag).not.toBeNull();
    const cls = /class="([^"]*)"/.exec(tag![0])![1].split(/\s+/);
    expect(cls).toContain('xl:sticky');
    // Жодного неприставного `sticky` і жодного нижчого порога: тоді форма липла б на планшеті.
    expect(cls.filter((c) => /(^|:)sticky$/.test(c) && c !== 'xl:sticky')).toEqual([]);
    const grid = /<div class="([^"]*grid-cols[^"]*)"/.exec(html);
    expect(grid![1]).toContain('xl:grid-cols-');
    expect(grid![1]).not.toMatch(/(^|\s)(sm|md|lg):grid-cols-/);
  });
});
