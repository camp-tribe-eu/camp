import { budget, countryFuel, FUEL, priceFor } from '@/lib/fuel';
import type { LegResult, TripRequest, TripStop } from '@/lib/plan';

// CAMP-442 (442/9, 442/20) — що коштує пальне на плані.
//
// 🔴 УСЯ АРИФМЕТИКА ТА Ж, ЩО В КАЛЬКУЛЯТОРІ ПОЇЗДКИ: `budget()` і `priceFor()`
// з lib/fuel.ts, ціна — з бюлетеня Комісії. Тут немає ні своєї формули, ні
// своєї ціни; лише вибір, яку ціну й яку відстань підставити.
//
// 🔴 ВІДСТАНЬ — ПО ПРЯМІЙ, і так це й названо в результаті. Маршрутизатора
// немає, тож реальна дорога довша: цифра нижня оцінка, а не вартість шляху.
//
// 🔴 ПОРОЖНЯ ВИТРАТА АБО ПАЛЬНЕ — ЦІНИ НЕМАЄ. Витрату не вгадуємо й не
// підставляємо «типову»: вона залежить від авто, і одне число, взяте з повітря,
// було б найбільшою частиною відповіді.

export interface FuelEstimate {
  /** Відстань, за якою пораховано: сума прямих по перегонах, метри. */
  straightM: number;
  litres: number;
  cost: number;
  pricePerLitre: number;
  fuel: 'diesel' | 'petrol';
  /** Звідки ціна: назва країни, або «EU average», коли місця в різних країнах чи країну не знаємо. */
  priceFrom: string;
  bulletinDate: string;
}

export type FuelAnswer =
  | { status: 'estimated'; estimate: FuelEstimate }
  /** Людина не вказала витрату — нічого не малюється. */
  | { status: 'not-asked' }
  | { status: 'no-fuel-type' }
  /** Не всі перегони дали план: відстань неповна, а неповну суму не друкуємо. */
  | { status: 'incomplete' }
  | { status: 'no-price' };

/**
 * 🔴 Країна зупинки береться з її КООРДИНАТ, а не з того, що написано в записі:
 * запис приходить і з посилання, а посилання пише хто завгодно (`c:"mt"` на
 * Ліоні подало б ціну Мальти). Країна, яку координати не підтверджують, —
 * невідома, і ціна стає середньою по ЄС. Ящики грубі (материкова частина й
 * основні острови); поза ними — теж невідома, а не хибна.
 */
const BOX: Record<string, [number, number, number, number]> = {
  AT: [46.3, 9.5, 49.1, 17.2], BE: [49.4, 2.5, 51.6, 6.5], BG: [41.2, 22.3, 44.3, 28.7],
  HR: [42.3, 13.4, 46.6, 19.5], CY: [34.5, 32.2, 35.8, 34.7], CZ: [48.5, 12.0, 51.1, 18.9],
  DK: [54.5, 8.0, 57.8, 15.3], EE: [57.5, 21.7, 59.8, 28.3], FI: [59.7, 19.0, 70.2, 31.7],
  FR: [41.3, -5.3, 51.2, 9.7], DE: [47.2, 5.8, 55.1, 15.1], GR: [34.7, 19.3, 41.8, 29.7],
  HU: [45.7, 16.0, 48.7, 22.9], IE: [51.3, -10.8, 55.5, -5.9], IT: [35.4, 6.6, 47.1, 18.6],
  LV: [55.6, 20.9, 58.1, 28.3], LT: [53.8, 20.9, 56.5, 26.9], LU: [49.4, 5.7, 50.2, 6.6],
  MT: [35.7, 14.1, 36.2, 14.7], NL: [50.7, 3.3, 53.6, 7.3], PL: [48.9, 14.0, 54.9, 24.2],
  PT: [36.9, -9.6, 42.2, -6.1], RO: [43.6, 20.2, 48.3, 29.8], SK: [47.7, 16.8, 49.7, 22.6],
  SI: [45.4, 13.3, 46.9, 16.7], ES: [35.9, -9.4, 43.9, 4.4], SE: [55.3, 10.9, 69.1, 24.2],
};

export function countryOfStop(stop: TripStop): string {
  const code = stop.country?.toUpperCase();
  const box = code ? BOX[code] : undefined;
  if (!code || !box) return "";
  const { lat, lon } = stop.point;
  return lat >= box[0] && lon >= box[1] && lat <= box[2] && lon <= box[3] ? code : "";
}

export function fuelAnswer(trip: TripRequest, legs: LegResult[]): FuelAnswer {
  const { consumptionL100, fuel } = trip.vehicle;
  if (consumptionL100 === null) return { status: 'not-asked' };
  if (fuel === null) return { status: 'no-fuel-type' };

  let straightM = 0;
  for (const l of legs) {
    if (l.outcome.status !== 'planned') return { status: 'incomplete' };
    straightM += l.outcome.plan.lengthM;
  }

  // Одна країна на всіх зупинках — її ціна. Інакше (кілька країн, місце без
  // країни, бо введено координати, або країна, яку координати не підтверджують)
  // — середня по ЄС з того ж бюлетеня.
  const codes = new Set(trip.stops.map(countryOfStop));
  const only = codes.size === 1 ? [...codes][0] : "";
  const national = only !== "" ? priceFor(only, fuel) : null;
  const pricePerLitre = national ?? FUEL.euAverage[fuel];
  if (pricePerLitre === null) return { status: 'no-price' };
  const priceFrom = national !== null ? (countryFuel(only)?.name ?? only) : 'EU average';

  const b = budget({
    km: straightM / 1000,
    litresPer100: consumptionL100,
    pricePerLitre,
    nights: 0,
    campsitePerNight: 0,
    people: 1,
  });
  return {
    status: 'estimated',
    estimate: {
      straightM,
      litres: b.litres,
      cost: b.fuel,
      pricePerLitre,
      fuel,
      priceFrom,
      bulletinDate: FUEL.bulletinDate,
    },
  };
}
