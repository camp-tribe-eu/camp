import { budget, countryFuel, FUEL, priceFor } from '@/lib/fuel';
import type { LegResult, TripRequest } from '@/lib/plan';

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

export function fuelAnswer(trip: TripRequest, legs: LegResult[]): FuelAnswer {
  const { consumptionL100, fuel } = trip.vehicle;
  if (consumptionL100 === null) return { status: 'not-asked' };
  if (fuel === null) return { status: 'no-fuel-type' };

  let straightM = 0;
  for (const l of legs) {
    if (l.outcome.status !== 'planned') return { status: 'incomplete' };
    straightM += l.outcome.plan.lengthM;
  }

  // Одна країна на всіх зупинках — її ціна. Інакше (кілька країн або місце
  // без країни, бо введено координати) — середня по ЄС з того ж бюлетеня.
  const codes = new Set(trip.stops.map((s) => s.country?.toUpperCase() ?? ''));
  const only = codes.size === 1 ? [...codes][0] : '';
  const national = only !== '' ? priceFor(only, fuel) : null;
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
