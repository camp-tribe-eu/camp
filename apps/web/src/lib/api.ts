// CAMP-34: the one place that knows where the API lives.
//
// The API runs on our VPS, the site on Cloudflare Pages, so this is a real
// cross-origin call and the base URL differs per environment. Hard-coding
// it in pages would mean finding every call site the day the host changes.

import { publishedCountries } from './unpublished-countries';
import type { SpotSource } from './sources';
import type { Tariff } from './tariffs';
// CAMP-168: the official bathing water classification for a season.
import type { BathingWater } from './bathing';
// CAMP-164: what the EEA air quality index holds for a campsite.
import type { AirQualityFacts } from './air-quality';
// CAMP-255: may a motorhome stay the night here.
import type { OvernightFacts } from './overnight';
import { readRegionInsights, type RegionInsights } from './region-insights';
import { readHubStats, type HubRegionStats } from './hub-stats';

export type { SpotSource };
export type { Tariff };

export const API_BASE =
  process.env.API_BASE_URL ?? 'http://localhost:3001';

/**
 * CAMP-69: every call to our API goes through here.
 *
 * 🔴 One function rather than eleven `fetch` calls, and the reason is
 * the rate limit.
 *
 * The API throttles public callers. The build is not a public caller —
 * it asks for all 9 830 campsites in about two minutes, roughly forty
 * times the limit — so it identifies itself with a token the public does
 * not have. A header that has to be added at each call site is a header
 * the twelfth call site will not have, and the failure is invisible:
 * that one endpoint quietly starts returning 429 and its pages vanish.
 *
 * Measured, not imagined. Before this existed, a throttled build exited
 * **0** and produced **580** campsite pages instead of 9 830, because
 * `getSpot` returns null rather than throwing. Silence all the way down.
 *
 * ⚠️ Server-side only. `API_BUILD_TOKEN` has no `NEXT_PUBLIC_` prefix, so
 * it is never in the browser bundle — which is the point: a token shipped
 * to every reader is not a token.
 */
// 🔴 ПІД ЦИМ ІМЕНЕМ У ЗАСТОСУНКУ ДВА РІЗНІ ТИПИ, і мій імпорт затінив
// місцевий: `RegionSummary` нижче в цьому файлі має `spots` і
// `indexable` і описує регіон СТОРІНОК, а той, що в `map-chunks`, —
// регіон МАПИ з `slug` і `count`. Три сторінки впали на typecheck.
// Псевдонім тут дешевший за перейменування, але сам факт варто знати.
import type { RegionSummary as MapRegion } from './map-chunks';

export async function apiFetch(
  path: string,
  init: RequestInit & { next?: { revalidate?: number } } = {},
): Promise<Response> {
  const token = process.env.API_BUILD_TOKEN;
  return fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...(init.headers as Record<string, string> | undefined),
      ...(token ? { 'x-build-token': token } : {}),
    },
  });
}

/**
 * Перелік регіонів мапи — 812 рядків, які міняються раз на тиждень.
 *
 * 🔴 ОДНА ФУНКЦІЯ НА ТРИ ВИКЛИКИ, І ДВА З НИХ НЕ МАЛИ ПІДКАЗКИ ПРО
 * КЕШ. `map/page.tsx` просив із `revalidate: 86400`, а
 * `data/spots/index.json` і `data/spots/[country]/[chunk]` — без нічого.
 * У Next 15 `fetch` без підказки не кешується взагалі, тож кожен чанк
 * ходив по мережу заново.
 *
 * 🔴 ЦЕ КЛАЛО МАПУ В DEV ЦІЛКОМ. На вигляді «уся Європа» мапа просить
 * десятки чанків ПАРАЛЕЛЬНО; `generateStaticParams` кожного з них бив у
 * цей ендпоінт; понад 120 однакових запитів за хвилину впиралися у наш
 * власний `DEFAULT_LIMIT`, API віддавав 429, маршрут кидав, браузер
 * діставав 500 — і на мапі не було ЖОДНОГО кемпінга, не лише
 * підсвіченого. Заміряно 13 і 14.10.2026; обидва рази я спершу шукав
 * дефект у коді, бо `curl` на той самий чанк віддавав 200.
 *
 * Витримка — та сама доба, що вже стояла на сторінці мапи: число не
 * вигадане тут, а взяте з єдиного місця, де воно було.
 */
let regionsInFlight: Promise<MapRegion[]> | null = null;

export function mapRegions(): Promise<MapRegion[]> {
  // 🔴 ОДИН ЗАПИТ НА ПРОЦЕС, І ВИТРИМКИ САМОЇ ПО СОБІ БУЛО ЗАМАЛО.
  // Заміряно 14.10.2026: сама `revalidate: 86400` підняла мапу з нуля
  // кемпінгів до 72, але частина чанків і далі віддавала 500. Кеш
  // `fetch` не склеює запити, що летять ОДНОЧАСНО: десятки чанків
  // стартують разом, усі промахуються повз порожній кеш в одну мить і
  // всі йдуть у мережу. Спільна обіцянка склеює саме цей випадок.
  //
  // 🔴 ПРОВАЛ НЕ КЕШУЄТЬСЯ. Якби відхилена обіцянка лишилась у змінній,
  // одна тимчасова 429 клала б мапу до перезапуску процесу — тобто
  // лікування було б гіршим за хворобу.
  //
  // 🔴 CAMP-476: І УСПІХ ТЕЖ НЕ ТРИМАЄТЬСЯ ДОВШЕ ЗА ПОЛІТ. Спільна обіцянка
  // жила весь процес: перша успішна відповідь ставала відповіддю назавжди,
  // і тижневий імпорт OSM не доходив до мап країн, доки процес не
  // перезапустять (а без змін у main нічний викат його не перезапускає).
  // У тестах той самий механізм робив результат залежним від порядку
  // файлів. Склеювати треба лише ОДНОЧАСНІ запити — це й є «в польоті»;
  // за пізніші відповідає витримка `fetch` (доба) нижче.
  if (regionsInFlight === null) {
    regionsInFlight = fetchMapRegions().finally(() => {
      regionsInFlight = null;
    });
  }
  return regionsInFlight;
}

async function fetchMapRegions(): Promise<MapRegion[]> {
  const res = await apiFetch('/spots/map/regions', {
    next: { revalidate: 86400 },
  });
  if (!res.ok) {
    // 🔴 429 МАЄ НАЗВАТИ СЕБЕ. Два дні я шукав дефект у коді, бо бачив
    // лише «500» у браузері й «429» у логу, а причиною була відсутня
    // змінна оточення. Повідомлення, яке називає її, коштує рядка.
    throw new Error(
      res.status === 429
        ? 'Region index request was rate-limited (429). У dev це майже завжди ' +
          'означає, що `API_BUILD_TOKEN` не заданий для веб-застосунку — ' +
          'див. apps/web/.env.example.'
        : `Region index request failed: ${res.status}`,
    );
  }
  const regions = (await res.json()) as MapRegion[];
  // 🔴 Порожній перелік — це збій, а не порожня мапа. Перевірка була в
  // двох із трьох викликів; тепер вона там, де її не обійти.
  if (regions.length === 0) {
    throw new Error('No regions to build map chunks from.');
  }
  return regions;
}

export type AmenityValue = 'yes' | 'no' | 'unknown';

export interface Amenities {
  electricity: AmenityValue;
  water: AmenityValue;
  shower: AmenityValue;
  toilets: AmenityValue;
  dogFriendly: AmenityValue;
  wifi: AmenityValue;
  greyWater: AmenityValue;
  laundry: AmenityValue;
  /** Any level of wheelchair access, including `limited`. */
  wheelchair: AmenityValue;
  /** Step-free access only — `limited` is a no here. See ACCESSIBILITY_KEYS. */
  wheelchairFull: AmenityValue;
}

export type AmenityKey = keyof Amenities;

/**
 * 🔴 One list, in one place, in the order a reader reads them.
 *
 * Adding `toilets` meant finding five separate hard-coded copies of the
 * same five keys — in the JSON-LD, the region cards, the campsite page,
 * the map popup and the GeoJSON route — and being sure none was missed.
 * Grep found them, but grep is not a guarantee, and the failure mode is
 * an amenity that exists in the data and is invisible on one surface
 * with nothing to indicate it.
 *
 * The next one is a line here.
 */
export const AMENITY_KEYS: AmenityKey[] = [
  'electricity',
  'water',
  'shower',
  // Sanitary facilities together: a reader checking for one is checking
  // for the other.
  'toilets',
  'greyWater',
  'laundry',
  'dogFriendly',
  'wifi',
  // 🔴 Last in this list but shown in their own group — see
  // ACCESSIBILITY_KEYS. They belong here so nothing that walks every
  // amenity (the GeoJSON route, the campsite page) can miss them.
  'wheelchair',
  'wheelchairFull',
];

/**
 * CAMP-25: accessibility is its own group on every surface.
 *
 * 🔴 Not a style choice. Someone scanning for a shower and someone who
 * cannot climb a step are not doing the same thing, and the second is the
 * one competitors leave out — which is the whole reason the card exists.
 * Burying it as tick-box nine of eleven is how it gets missed.
 */
export const ACCESSIBILITY_KEYS: AmenityKey[] = ['wheelchair', 'wheelchairFull'];

/** Everything that is not accessibility, in reading order. */
export const GENERAL_AMENITY_KEYS: AmenityKey[] = AMENITY_KEYS.filter(
  (k) => !ACCESSIBILITY_KEYS.includes(k),
);

/** Full labels — the campsite page and the structured data. */
export const AMENITY_LABEL: Record<AmenityKey, string> = {
  electricity: 'Electricity',
  water: 'Drinking water',
  shower: 'Showers',
  toilets: 'Toilets',
  greyWater: 'Grey-water disposal',
  laundry: 'Laundry',
  dogFriendly: 'Dogs allowed',
  wifi: 'Wi-Fi',
  // 🔴 The wording carries the distinction the data makes. "Wheelchair
  // access" alone would read as step-free to the person who needs it,
  // and 43 of our 87 answered sites are tagged `limited` — so saying it
  // plainly is the difference between a useful filter and a wasted trip.
  wheelchair: 'Wheelchair access, incl. limited',
  wheelchairFull: 'Step-free wheelchair access',
};

/**
 * CAMP-441 (65): one plain line per facility type, for the Facilities list
 * of the campsite page. The one place this text lives; `Record<AmenityKey,…>`
 * means a new amenity does not compile until it has a line. Each line says
 * what the facility IS, neutrally, never that this campsite has it — that is
 * the Yes / No / Not recorded beside it, and "No · Dogs are allowed" must not
 * happen. Each line claims no more than EVERY OSM tag mapped to the key
 * guarantees (apps/api/src/osm/tag-mapping.ts): `dryer=yes` alone sets
 * laundry, `socket=*` alone sets electricity.
 */
export const AMENITY_DESCRIPTION: Record<AmenityKey, string> = {
  electricity: 'Electric power on the site.',
  water: 'Water point on the site.',
  shower: 'Shower facilities.',
  toilets: 'Toilet facilities.',
  greyWater: 'Disposal point for chemical-toilet cassettes and waste water.',
  laundry: 'Laundry facilities.',
  dogFriendly: 'Dogs staying on the site.',
  wifi: 'Wi-Fi internet access.',
  wheelchair: 'Access for wheelchair users, fully or in part.',
  wheelchairFull: 'Fully step-free access for wheelchair users.',
};

/** Short labels — the chips on listing cards, where space is the constraint. */
export const AMENITY_LABEL_SHORT: Record<AmenityKey, string> = {
  electricity: 'Electricity',
  water: 'Water',
  shower: 'Showers',
  toilets: 'Toilets',
  greyWater: 'Grey water',
  laundry: 'Laundry',
  dogFriendly: 'Dogs',
  wifi: 'Wi-Fi',
  // 🔴 Short, but the distinction survives. "Wheelchair" alone reads as
  // step-free to the person who needs it, and 43 of our 87 answered
  // campsites are tagged `limited` — so the qualifier stays even here,
  // where space is the constraint.
  wheelchair: 'Wheelchair, incl. limited',
  wheelchairFull: 'Step-free',
};

/** The campsite types a reader can filter by, in the card's order. */
export const SPOT_TYPES = ['free', 'paid', 'camper_stop', 'rv_park', 'wild'] as const;
export type SpotType = (typeof SPOT_TYPES)[number];

/**
 * Short labels — the filter chips. `SPOT_TYPE_LABEL` further down is the
 * prose form ("Free campsite", "Wild camping spot") that a sentence on a
 * page needs; a chip has one line and says the distinguishing word.
 */
export const SPOT_TYPE_LABEL_SHORT: Record<SpotType, string> = {
  free: 'Free',
  paid: 'Paid',
  camper_stop: 'Camper stop',
  rv_park: 'RV park',
  wild: 'Wild camping',
};

// CAMP-33: the computed surroundings. Mirrors apps/api/src/osm/spot-context.ts.
export type WaterKind = 'sea' | 'lake' | 'reservoir' | 'river';
export type TerrainType = 'flat' | 'rolling' | 'hilly' | 'mountainous';

export interface NearestFeature {
  m: number;
  name?: string;
}

export interface SpotContext {
  water?: NearestFeature & { kind: WaterKind };
  town?: NearestFeature;
  supermarket?: NearestFeature;
  station?: NearestFeature;
  elevation?: number;
  terrain?: { relief: number; type: TerrainType };
  at?: { lat: number; lon: number };
}

/** 98 → "98 m"; 2616 → "2.6 km". Never rounded in the flattering direction. */
export function formatDistance(m: number): string {
  return m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`;
}

export const WATER_LABEL: Record<WaterKind, string> = {
  sea: 'Sea',
  lake: 'Lake',
  reservoir: 'Reservoir',
  river: 'River',
};

export const TERRAIN_LABEL: Record<TerrainType, string> = {
  flat: 'Flat',
  rolling: 'Rolling',
  hilly: 'Hilly',
  mountainous: 'Mountainous',
};

// 🔴 Один тип на весь проєкт. Оголошений двічі, він розійшовся б при
// першій же зміні форми — і розбіжність між API та мапою не впіймав би
// жоден тест, бо обидва боки компілювались би окремо.
export type { Outline } from '@/lib/outline';

export interface Spot {
  slug: string;
  name: string | null;
  country: string;
  region: string | null;
  type: 'free' | 'paid' | 'wild' | 'camper_stop' | 'rv_park';
  lat: number;
  lon: number;
  /**
   * CAMP-352. Обрис ділянки з OpenStreetMap, або `null`.
   *
   * 🔴 `null` означає «в OSM це крапка», а не «ми не знаємо». Заміряно
   * 19.10.2026 по 63 159 кемпінгах: обрис мають 55,1%. Малювати межу
   * там, де першоджерело її не знає, — вигадка, а сторінка кемпінгу
   * саме тим і торгує, що нічого не вигадує.
   */
  outline?: import('@/lib/outline').Outline | null;
  amenities: Amenities;
  ownerOverrides: Record<string, unknown>;
  /**
   * The day OUR importer last found this campsite in OpenStreetMap.
   * 🔴 Not an edit date: it is stamped on every campsite every week.
   */
  lastSeenAt: string | null;
  /**
   * CAMP-256: the day a MAPPER last edited the OpenStreetMap record, as
   * an ISO instant — the API's `osm_record_edited_at`.
   *
   * 🔴 The OTHER date, the one the page prints under "Record last edited".
   * `null` is "not known" (a DATAtourisme row has no OSM object; an OSM
   * row loaded before the extract carried it has none yet). Optional,
   * because the API and the site deploy separately and an API that has not
   * learned it yet omits it; the page then says "Not known" — and reads
   * it ONLY through `recordAge` (lib/record-age.ts), never as a date of
   * its own, and never falls back to `lastSeenAt`.
   */
  osmRecordEditedAt?: string | null;
  missingSince: string | null;
  /**
   * CAMP-105: false when this page carries nothing but a name and a
   * point. Decided by the API in SQL, so the page and the sitemap cannot
   * disagree. Defaults to true if an older API omits it — a page that
   * ranks when it should not is visible; one that quietly vanishes is not.
   */
  indexable?: boolean;
  context: SpotContext;
  /** CAMP-190: the nearest webcams, with our distance. Never an image. */
  // 🔴 `null` means the catalogue has not been imported — NOT "no camera
  // near here", which is `[]`. The two print different sentences and
  // conflating them put a false claim about coverage on every page in
  // Europe; keeping the `null` in the type is what stops a future
  // `spot.webcams ?? []` putting it back.
  webcams?: import('./webcams').Webcam[] | null;
  /**
   * CAMP-101. The operator's own words, in their own language — carried
   * verbatim and rendered with `lang`. We never translate them: a machine
   * translation of somebody's description, published as if it were
   * theirs, is invention.
   */
  description: string | null;
  descriptionLang: string | null;
  /** Official national classification, 1–5, where a source publishes one. */
  stars: number | null;
  website: string | null;
  /**
   * CAMP-141: how to reach the place, from OpenStreetMap.
   *
   * 🔴 Separate from `website` above, which DATAtourisme fills. Two
   * sources, two fields, and the page decides which to show — rather
   * than one field whose meaning depends on which import ran last.
   * 🔴 The whole object is optional, not just its keys.
   *
   * The column is NOT NULL DEFAULT '{}', so a current API always sends
   * one — but `getSpot` is `res.json()` with a day of cache behind it,
   * and a web deploy ahead of the API, or one stale cached payload, made
   * the page throw on `spot.contact.address`. Review demonstrated it.
   * Optional here plus `?? {}` at every use costs nothing and cannot
   * take a page down.
   *
   * Every key is optional because OSM tagging is voluntary: measured
   * over a 25 793-row extract with this same mapping, 74.7% of
   * campsites carry something here and 25.3% carry nothing. (An earlier
   * version of this sentence said 65.9% / 34.1%, which is the narrower
   * count of website, phone or email only — right number, wrong
   * question.)
   */
  contact?: {
    website?: string;
    phone?: string;
    email?: string;
    operator?: string;
    openingHours?: string;
    capacity?: number;
    address?: { street?: string; city?: string; postcode?: string };
  };
  /** Which source gave which field, and when it last changed it. */
  sources: SpotSource[];
  /**
   * Коди зон попереджень цього кемпінга (CAMP-287).
   *
   * 🔴 `null` і `[]` — різні відповіді, і їх не можна злити. `null`:
   * резолвер сюди не дійшов, ми не знаємо зони, і панель мовчить.
   * `[]`: дійшов і зон не знайшов.
   *
   * 🔴 `[]` НЕ ОЗНАЧАЄ «попереджень тут немає» — цей коментар казав так
   * і суперечив коду. Кемпінг без жодного коду неможливо зіставити з
   * жодною зоною, тож усі попередження його країни стають
   * `unlocatable` (`warnings.ts`, гілка `mine.size === 0`), і панель
   * каже «не показуємо всього», а не «спокійно». Так поводяться Швеція
   * (2 290 кемпінгів), Естонія (465) і 282 з 305 латвійських: їхні
   * зони задані полігонами, а не кодами.
   */
  warningAreas?: string[] | null;
  /**
   * CAMP-255: may a motorhome stay the night here — `allowed`,
   * `forbidden` or `unknown`, with the source and the day beside every
   * answer that is not `unknown`.
   *
   * 🔴 Optional, and read ONLY through `readOvernight` (lib/overnight.ts),
   * never off this field: `getSpot` is a cached `res.json()` and the API
   * deploys separately, so a payload written before this field existed
   * must read as "not known" rather than throw, and an answer that arrives
   * without a source must read as "not known" too.
   */
  overnight?: OvernightFacts;
  /**
   * CAMP-147: the price list — a table, never one number.
   *
   * 🔴 Optional, and every reader of it uses `?? []`. Same reason as
   * `contact` above: the API and the site deploy separately and
   * `getSpot` is a cached `res.json()`, so a payload written before this
   * field existed must produce a page with no price table rather than a
   * page that throws.
   *
   * 🔴 Every entry carries a validity period, because the API refuses to
   * send one that does not — and `lib/tariffs.ts` refuses again on the
   * way to the screen. Two independent locks on the one rule CAMP-147
   * calls forbidden.
   */
  tariffs?: Tariff[];
  /**
   * CAMP-168: the nearest officially designated bathing water, or null.
   *
   * 🔴 Optional here and `?? null` at the use, for the same reason as
   * `contact` and `tariffs` above: `getSpot` is a cached `res.json()`
   * and the API deploys separately. A payload written before this field
   * existed must produce a page that says no bathing water is designated
   * nearby — which is visible and reportable — rather than a page that
   * throws.
   *
   * 🔴 `season` is REQUIRED inside it. There is no shape of this object
   * without a year, because a class without its season is the one thing
   * CAMP-168 exists to prevent.
   */
  bathingWater?: BathingWater | null;
  /**
   * CAMP-503: fuel, EV charging, water, dump, gas — on site and nearby. The
   * radii are the ones the query used. Optional: the API deploys separately,
   * and a payload without it must draw nothing, not throw.
   */
  campServices?: CampServicesPayload;
  /** CAMP-502: possible disturbance (distances). Absent or empty = no block. */
  disturbance?: DisturbancePayload;
  /** CAMP-503: the owner's pitch hookup. Absent unless the owner filled it. */
  hookup?: Hookup;
  /**
   * CAMP-164: the nearest EEA air quality station's latest reported hour,
   * the 1 km modelled index where no station is near, or `none`.
   *
   * 🔴 Optional, for the same reason as `bathingWater` above: `getSpot` is
   * a cached `res.json()` and the API deploys separately, so a payload
   * written before this field existed must produce a page that says we
   * hold no air-quality data here rather than one that throws.
   *
   * 🔴 FACTS, not a verdict: nothing in it says whether a reading is still
   * fresh. The page decides that against a clock (lib/air-quality.ts), and
   * `AirQualityNote` takes it as `unknown` and checks it — this type is a
   * promise, `readAirQuality` is the check.
   */
  airQuality?: AirQualityFacts | null;
  /**
   * How many further prices the source publishes with no season.
   *
   * Printed on the page. A table that quietly shows 3 of 11 tariffs has
   * misrepresented the price list by omission.
   */
  tariffsWithheld?: number;
}

export interface NearbySpot {
  slug: string;
  name: string | null;
  country: string;
  region: string | null;
  type: Spot['type'];
  metres: number;
}

/** CAMP-524: «If it's full here». Mirrors apps/api/src/spots/plan-b.ts. */
export interface PlanB {
  /** Printed verbatim beside the block; no sentence, no block. */
  ranking: string;
  radiusM: number;
  items: {
    slug: string;
    name: string | null;
    path: string;
    type: string;
    metres: number;
    elevation: number | null;
    elevationDelta: number | null;
  }[];
}

export interface SpotIndexEntry {
  country: string;
  region: string;
  slug: string;
  lastSeenAt: string | null;
  /** When the page's content last actually changed — the sitemap's lastmod. */
  contentChangedAt: string | null;
  /**
   * CAMP-105: false when the page carries nothing but a name and a point.
   *
   * Decided by the API in SQL, never recomputed here — the sitemap asks
   * this about ten thousand pages and the page asks it about one, and two
   * implementations of one rule drift.
   */
  indexable: boolean;
}

/** Null rather than throw: a missing campsite is a 404, not a broken build. */
export async function getSpot(
  country: string,
  region: string,
  slug: string,
): Promise<{ spot: Spot; nearby: NearbySpot[]; planB?: PlanB | null } | null> {
  const res = await apiFetch(`/spots/${encodeURIComponent(country)}/${encodeURIComponent(
      region,
    )}/${encodeURIComponent(slug)}`,
    // Campsite data changes at most once a week (CAMP-28), so revalidating
    // daily is already far more often than the data moves.
    { next: { revalidate: 86400 } },
  );
  if (!res.ok) return null;
  return res.json();
}

export async function getSpotIndex(): Promise<SpotIndexEntry[]> {
  const res = await apiFetch(`/spots/index`, {
    next: { revalidate: 86400 },
  });
  if (!res.ok) return [];
  return res.json();
}

// ── CAMP-71: hubs ────────────────────────────────────────────────────────

export interface CountrySummary {
  country: string;
  spots: number;
  regions: number;
}

export interface RegionSummary {
  region: string;
  slug: string;
  spots: number;
  /** False below the threshold — the page exists but carries `noindex`. */
  indexable: boolean;
  /**
   * CAMP-441: ISO 3166-2, for the coat of arms on the region card. Optional
   * because the API deploys separately; null where the code is not exactly one.
   */
  iso3166_2?: string | null;
  /**
   * CAMP-255: how many of this region's campsites have a confirmed
   * overnight answer, counted from OUR rows. Unknown is NOT sent: it is
   * `spots - allowed - forbidden`, derived in `overnightCoverage`, so the
   * three cannot add up to something else.
   *
   * Optional because the API deploys separately; a payload without them
   * reads as "nothing confirmed", which is the safe direction.
   */
  overnightAllowed?: number;
  overnightForbidden?: number;
  /** `YYYY-MM-DD`: the last time an import found these campsites in OSM. */
  overnightReadAt?: string | null;
}

export interface SpotCard {
  slug: string;
  name: string | null;
  country: string;
  region: string | null;
  type: Spot['type'];
  amenities: Amenities;
  /**
   * CAMP-441, the region listing only, and optional because the API
   * deploys separately: an API from before sends none, and the card then
   * draws its region's cloud without a mark instead of an outline.
   */
  lat?: number;
  lon?: number;
  /** GeoJSON Polygon/MultiPolygon, or null where OSM holds a point. */
  outline?: unknown;
}

export async function getCountries(): Promise<CountrySummary[]> {
  const res = await apiFetch(`/spots/countries`, {
    next: { revalidate: 86400 },
  });
  // CAMP-490: читач не бачить `ax` як країну й приховані країни — ніде.
  return res.ok ? publishedCountries(await res.json()) : [];
}

export async function getRegions(country: string): Promise<RegionSummary[]> {
  const res = await apiFetch(`/spots/${encodeURIComponent(country)}/regions`,
    { next: { revalidate: 86400 } },
  );
  return res.ok ? res.json() : [];
}

/**
 * The hub's filtered answer. Everything past `items` is OPTIONAL because
 * the API deploys separately: a payload without them is the unfiltered
 * hub, and the page then draws no counts rather than wrong ones.
 */
export interface RegionListingData {
  region: string | null;
  /** Every live site in the region, filters ignored. */
  total: number;
  /** Sites that pass the filters — the "N sites match" number, counted in SQL. */
  matched?: number;
  /** Failed only for want of data: no requested amenity is a recorded no. */
  unknownExcluded?: number;
  items: SpotCard[];
  facets?: {
    types: Partial<Record<SpotType, number>>;
    amenities: Partial<Record<AmenityKey, number>>;
    /**
     * CAMP-520. `unknown` on purpose: it is read through `readStyleFacet`
     * (lib/travel-styles.ts), and an API from before the card sends none.
     */
    styles?: Partial<Record<string, unknown>>;
  };
  /** One per active filter: how many match with only that one removed. */
  dropOne?: { kind: 'type' | 'amenity' | 'style'; key: string; matched: number }[];
}

const NO_REGION: RegionListingData = { region: null, total: 0, items: [] };

/**
 * @param search  the filter, sort and unknown parameters after `?page=N`,
 *                from `hub-filters.ts` `apiSearch` — `''` for the plain hub.
 * @param live    the call is made on a reader's request (the `/filter`
 *                route renders per request), so an API that cannot be
 *                reached at all is answered like an API that said 5xx:
 *                no region, which the page turns into a 404.
 *
 * 🔴 `live` is opt-in and the build never sets it. At build time a
 * network failure MUST throw: `getSpot` returning null on a throttled
 * API once produced 580 pages out of 9 830 with exit code 0 (see
 * `apiFetch`), and a swallowed `fetch failed` here would do the same to
 * every region hub.
 */
export async function getRegionSpots(
  country: string,
  region: string,
  page = 1,
  search = '',
  { live = false }: { live?: boolean } = {},
): Promise<RegionListingData> {
  const path = `/spots/${encodeURIComponent(country)}/${encodeURIComponent(
    region,
  )}?page=${page}${search}`;
  let res: Response;
  try {
    res = await apiFetch(path, { next: { revalidate: 86400 } });
  } catch (e) {
    if (!live) throw e;
    return NO_REGION;
  }
  if (!res.ok) return NO_REGION;
  return res.json();
}

export const REGION_PER_PAGE = 24;

/**
 * The counts behind "Camping in <region>" (region-insights.ts). A region
 * the API does not know, an older API without the route, or a payload of
 * the wrong shape all read as `null`: no block, never a sentence with a
 * hole in it. Same cache hint as every other build-time read; nothing
 * here makes the page dynamic.
 */
export async function getRegionInsights(
  country: string,
  region: string,
): Promise<RegionInsights | null> {
  const res = await apiFetch(
    `/spots/insights/${encodeURIComponent(country)}/${encodeURIComponent(region)}`,
    { next: { revalidate: 86400 } },
  );
  if (!res.ok) return null;
  return readRegionInsights(await res.json());
}

/**
 * The hub pages' figures, one row per region, validated row by row
 * (`readHubStats`): a row that does not read is dropped, the rest stay.
 * An API without the route — it deploys separately — yields no rows and
 * so no tiles, which is the safe direction.
 */
export async function getHubStats(country: string): Promise<HubRegionStats[]> {
  const res = await apiFetch(`/spots/hub-stats/${encodeURIComponent(country)}`, {
    next: { revalidate: 86400 },
  });
  if (!res.ok) return [];
  return readHubStats(await res.json());
}

// ── CAMP-41: the home page ───────────────────────────────────────────────

export interface SiteSummary {
  spots: number;
  countries: number;
  regions: number;
}

/** Real totals. The home page never rounds these up into a promise. */
export async function getSummary(): Promise<SiteSummary> {
  const res = await apiFetch(`/spots/summary`, {
    next: { revalidate: 86400 },
  });
  return res.ok ? res.json() : { spots: 0, countries: 0, regions: 0 };
}

/** The campsites we know most about — see the API for the ranking rule. */
export async function getNotable(): Promise<(SpotCard & {
  context?: SpotContext;
})[]> {
  const res = await apiFetch(`/spots/notable`, {
    next: { revalidate: 86400 },
  });
  return res.ok ? res.json() : [];
}

/**
 * "SI" → "Slovenia". Intl ships the list with the runtime, so this needs no
 * table of our own and no translation file — and it will follow the site's
 * language once i18n lands (CAMP-40).
 */
const displayNames = new Map<string, Intl.DisplayNames | null>();

/**
 * \ud83d\udd34 One `Intl.DisplayNames` per locale, not per call.
 *
 * Constructing it is expensive and this function is called once per
 * campsite. Measured 25.09.2026 by review: unpacking 61 422 search
 * documents cost **613 ms** of main thread, of which **420 ms was this
 * constructor** \u2014 on a desktop. A mid-range phone is three to five
 * times slower, and it lands as a long task while the reader is typing.
 *
 * Nothing about it is per-call: the same locale always yields the same
 * object. It was a constructor in a loop.
 */
function regionNames(locale: string): Intl.DisplayNames | null {
  if (!displayNames.has(locale)) {
    try {
      displayNames.set(
        locale,
        new Intl.DisplayNames([locale], { type: 'region' }),
      );
    } catch {
      // A runtime without this locale's data. Cached too, so a bad
      // locale costs one failed construction rather than 61 422.
      displayNames.set(locale, null);
    }
  }
  return displayNames.get(locale) ?? null;
}

export function countryName(code: string, locale = 'en'): string {
  const upper = code.toUpperCase();
  try {
    return regionNames(locale)?.of(upper) ?? upper;
  } catch {
    // `.of` throws on a malformed code, which is a per-code problem and
    // must not poison the cached formatter.
    return upper;
  }
}

export interface CampServicesPayload {
  nearbyM: number;
  onSiteM: number;
  items: {
    kind: string;
    /** CAMP-506: the traveller's need the kind answers (before/stay/trouble). */
    group?: string;
    /** Inside the campsite's mapped outline — the only "on site". */
    onSite: { name: string | null; metres: number; seen?: string | null } | null;
    /**
     * Water and dump only, no outline mapped: within `onSiteM` of the marked
     * point. A distance, not "on site". Optional: an API older than this field.
     */
    withinRadius?: { name: string | null; metres: number; seen?: string | null } | null;
    nearby: { name: string | null; metres: number; seen?: string | null } | null;
  }[];
}

/** CAMP-502: distances to a motorway / railway line / airport — never a noise measurement. */
export interface DisturbancePayload {
  radiusM: { road: number; rail: number; airport: number };
  items: { kind: string; metres: number; lon: number; lat: number; name: string | null }[];
}

/** CAMP-503: what the OWNER says about the pitch's mains socket. */
export interface Hookup {
  voltageV?: number;
  powerKw?: number;
  priceEurPerNight?: number;
}

const HOOKUP_KEYS = ['voltageV', 'powerKw', 'priceEurPerNight'] as const;

/** Only finite numbers survive: the page prints these as figures. */
export function readHookup(raw: unknown): Hookup | undefined {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const out: Hookup = {};
  for (const k of HOOKUP_KEYS) {
    const v = o[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Owner corrections win over OSM at read time (CAMP-86). */
export function withOwnerOverrides(spot: Spot): Spot {
  const o = spot.ownerOverrides ?? {};
  if (!Object.keys(o).length) return spot;
  return {
    ...spot,
    ...(typeof o.name === 'string' ? { name: o.name } : {}),
    ...(readHookup(o.hookup) ? { hookup: readHookup(o.hookup) } : {}),
    amenities: { ...spot.amenities, ...((o.amenities as Partial<Amenities>) ?? {}) },
  };
}

export const SPOT_TYPE_LABEL: Record<Spot['type'], string> = {
  paid: 'Campsite',
  free: 'Free campsite',
  wild: 'Wild camping spot',
  camper_stop: 'Camper stop',
  rv_park: 'Motorhome park',
};

// CAMP-73 — the campsites that are gone, and where to send their traffic.

export interface GoneSpot {
  /** The URL that must now answer 410. */
  path: string;
  name: string | null;
  missingSince: string;
  nearest: { path: string; name: string | null; metres: number } | null;
}

// 🔴 No getGone() here on purpose. The gone list is read from the file
// scripts/gen-gone.mjs writes, because the middleware reads that same
// file — and when the page fetched its own copy instead, Next's fetch
// cache handed it a stale one and the two disagreed about which
// campsites were gone. A second way to obtain the same data is what
// caused that, so there is now only one.

/**
 * Every country and region we hold, for the recovery offered on a 404.
 *
 * 🔴 Fetched once and embedded in the page rather than queried when
 * someone lands on a dead URL. A 404 page that needs the API to be up is
 * a 404 page that is broken exactly when things are going wrong.
 */
export interface Place {
  country: string;
  name: string;
  regions: { slug: string; name: string; spots: number }[];
}

export async function getPlaces(): Promise<Place[]> {
  const countries = await getCountries();
  return Promise.all(
    countries.map(async (c) => ({
      country: c.country,
      name: countryName(c.country),
      regions: (await getRegions(c.country)).map((r) => ({
        slug: r.slug,
        name: r.region,
        spots: r.spots,
      })),
    })),
  );
}
