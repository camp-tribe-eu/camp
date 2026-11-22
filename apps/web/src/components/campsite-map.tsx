"use client";

import { useCallback,
  useEffect, useRef, useState } from "react";
// 🔴 Named imports: maplibre-gl 6 is ESM-only and dropped the default
// export, so `import maplibregl from 'maplibre-gl'` compiles under
// TypeScript and then fails at bundle time with "does not contain a
// default export". Most examples online still show the old form.
import {
  AttributionControl,
  Map as MapLibreMap,
  NavigationControl,
  Popup,
  setWorkerUrl,
  type GeoJSONSource,
  type MapGeoJSONFeature,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  DEFAULT_SOURCE_ID,
  INITIAL_VIEW,
  MAP_SOURCES,
  type MapSource,
} from "@/lib/map-sources";
import {
  AMENITY_KEYS,
  AMENITY_LABEL,
  SPOT_TYPES,
  type AmenityKey,
} from "@/lib/api";
import {
  applyFilters,
  overnightTally,
  EMPTY_FILTERS,
  fromSearchParams,
  toSearchParams,
  type MapFilterState,
  type SpotProperties as FilterProperties,
} from "@/lib/map-filter";
import MapFilters, { MapCount } from "./map-filters";
import ZeroResultBeacon from "./zero-result-beacon";
import {
  HAZARD_COLOUR,
  MARKER_STROKE,
  TYPE_COLOUR,
  clusterCounts,
  dominantColourExpression,
  typeColourExpression,
} from "@/lib/map-palette";
import { LayerChip } from "./layer-chip";
import { WildfirePanel } from "./wildfire-panel";
import { droughtBeforeId, underBaseLabels } from "@/lib/map-layer-order";
import { PaintAborted, paintOffThread, type Painter } from "@/lib/drought-offthread";
import { makeDroughtWorker } from "@/lib/drought-worker-factory";
import { DroughtLayerPanel } from "./drought-layer-panel";
import { WarningPanel } from "./warning-panel";
import { canCountSpots, levelByZone, levelForSpot } from "@/lib/map-hazard";
import { WARNINGS_URL } from "./warnings-for-spot";
import {
  splitByForce,
  warningState,
  type Warning,
  type WarningFeed,
} from "@/lib/warnings";
import {
  DETAIL_ZOOM,
  chunkUrl,
  chunksInView,
  countInView,
  dataMessage,
  withinView,
  type Bounds,
  type MapDataState,
  type RegionSummary,
} from "@/lib/map-chunks";
import { askStyleWait, retryOnEvent } from "@/lib/retry-on-event";
import {
  satelliteFor,
  whySatelliteUnavailable,
  rasterSourceSpec,
} from "@/lib/satellite-sources";
import {
  DEFAULT_LAYERS,
  LAYERS,
  toggleLayer,
  type LayerId,
} from "@/lib/map-layers";
import {
  DROUGHT_RASTER_OPACITY,
  DROUGHT_URL,
  readDroughtPayload,
  type DroughtLayerState,
  type DroughtOverlay,
  type DroughtState,
} from "@/lib/drought";
import {
  WILDFIRE_URL,
  firesInView,
  formatDay,
  readFeed,
  wildfireState,
  type WildfireFeature,
  type WildfireState,
} from "@/lib/wildfires";
import { Button } from '@/components/button';

/** One campsite in the collection the map draws. */
interface SpotFeature {
  type: "Feature";
  geometry: { type: "Point"; coordinates: [number, number] };
  properties: FilterProperties;
}

// CAMP-31/32: the map, the switch that makes its supplier replaceable,
// and the markers.
//
// The two cards' acceptance criteria are behaviours, and each is
// implemented deliberately rather than falling out of the library:
//
//   1. the switch really changes the tile source — proven by the browser
//      fetching a different style document, not by the button changing
//      colour;
//   2. when one source is unavailable the map keeps working;
//   3. points cluster at low zoom, because 55 000 separate circles over
//      Europe is neither readable nor drawable;
//   4. a marker says what we actually know about a campsite, and never
//      more than that.

const INDEX_URL = "/data/spots/index.json";
const SOURCE_ID = "campsites";
const REGION_SOURCE = "campsite-regions";
const REGION_CIRCLE = "campsite-region-circles";

/** CAMP-221. The national orthophoto, when one covers what is on screen. */
const SATELLITE_SOURCE = "satellite-ortho";
// Which source id is actually on the map right now — see `apply()`.
// A boolean would not have caught the bug it exists for.
const SATELLITE_LAYER = "satellite-ortho-raster";
/** Ties the disabled button to the sentence that says why it is off. */
const SATELLITE_WHY_ID = "satellite-unavailable-reason";
const REGION_COUNT = "campsite-region-count";
const CLUSTER_LAYER = "campsite-clusters";
const COUNT_LAYER = "campsite-cluster-count";
const POINT_LAYER = "campsite-points";
// CAMP-112. 🔴 ОКРЕМЕ КІЛЬЦЕ ПІД МАРКЕРОМ, а не інший колір маркера.
// Колір крапки вже означає ТИП кемпінга (CAMP-222), і перефарбувати
// його означало б сказати двома мовами в одному пікселі: читач не
// відрізнить «це дикий майданчик» від «тут попередження».
const HAZARD_HALO = "campsite-hazard-halo";
// CAMP-200: the Copernicus EDO drought grid, laid under everything else.
const DROUGHT_SOURCE = "drought-cdi";
const DROUGHT_LAYER = "drought-cdi-overlay";
// CAMP-153: the Copernicus burnt-area perimeters.
const FIRE_SOURCE = "wildfires";
const FIRE_FILL = "wildfire-areas";
const FIRE_LINE = "wildfire-outlines";
/** Invisible, and the only thing a reader can realistically hit. */
const FIRE_HIT = "wildfire-hit";
/** Усе, що додали ми, а не основа — для `droughtBeforeId`. */
const OUR_LAYERS: ReadonlySet<string> = new Set([
  DROUGHT_LAYER, FIRE_FILL, FIRE_LINE, FIRE_HIT, REGION_CIRCLE, REGION_COUNT,
  SATELLITE_LAYER, CLUSTER_LAYER, COUNT_LAYER, POINT_LAYER, HAZARD_HALO,
]);
/** Everything under the pointer that means "a burnt area": the inside of a
 * big perimeter and the halo around a small one. */
const FIRE_CLICK_LAYERS = [FIRE_FILL, FIRE_HIT];

// 🔴 Tell MapLibre where its worker really is.
//
// The library locates the worker itself, with
// `new URL('./maplibre-gl-worker.mjs', import.meta.url)`. After bundling,
// import.meta.url is the Next chunk, so it asks for a file that does not
// exist there, gets the HTML 404 page, and the browser rejects it:
// "non-JavaScript MIME type of text/html".
//
// That failure is quiet in the worst way. The map still appears, the
// controls still work, raster layers still draw — and every VECTOR layer
// is missing, ours included, because parsing vector tiles is the worker's
// whole job. It reads as a data or styling bug, and it cost real time.
//
// scripts/copy-maplibre-worker.mjs puts the worker and its one dependency
// in public/maplibre/ at build time; this points the library at them.
// Module scope, so it runs before any map is constructed.
setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");

/**
 * 🔴 The one font every source in MAP_SOURCES serves.
 *
 * Checked, not assumed: all three OpenFreeMap styles declare exactly
 * `Noto Sans Regular/Bold/Italic` and the same glyph endpoint. A style
 * added later that serves different fonts would render the cluster
 * counts as nothing at all — silently, because a missing glyph range is
 * a console warning, not an error. Any new entry in MAP_SOURCES has to
 * be checked against this.
 */
const CLUSTER_FONT = ["Noto Sans Bold"];

/** What a campsite feature carries. Flat, because cluster leaves are flat. */
type SpotProperties = {
  slug: string;
  name: string | null;
  type: string;
  href: string;
} & Record<AmenityKey, string>;

/**
 * The closest thing we hold to a price. OSM records whether a site
 * charges, not how much — so this says which kind of place it is and
 * stops there. Inventing a number would be the easiest thing on this
 * page to get wrong and the hardest for a reader to check.
 */
const TYPE_LABEL: Record<string, string> = {
  free: "Free",
  paid: "Charges a fee",
  wild: "Wild camping",
  camper_stop: "Camper stop, free",
  rv_park: "Motorhome park",
};

/**
 * CAMP-127: one circle per region, for a view too wide for markers.
 *
 * 🔴 Drawn from the index, which is already in hand — so the wide view
 * costs nothing beyond what was fetched to decide what is in view. The
 * alternative was an empty map with a note saying to zoom in, and a
 * reader looking at an empty map does not read notes.
 *
 * The circle sits on the CENTROID OF THE CAMPSITES, not of the region's
 * shape: a region whose sites are all on one coast would otherwise put
 * its circle inland, where zooming in finds nothing.
 */
function drawRegions(
  m: InstanceType<typeof MapLibreMap>,
  regions: readonly RegionSummary[],
) {
  const data: GeoJSON.FeatureCollection = {
    type: "FeatureCollection",
    features: regions.map((r) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [r.lon, r.lat] },
      properties: { count: r.count, label: String(r.count) },
    })),
  };

  const existing = m.getSource(REGION_SOURCE) as GeoJSONSource | undefined;
  if (existing) {
    existing.setData(data);
  } else {
    m.addSource(REGION_SOURCE, { type: "geojson", data });
  }

  if (!m.getLayer(REGION_CIRCLE)) {
    m.addLayer({
      id: REGION_CIRCLE,
      type: "circle",
      source: REGION_SOURCE,
      paint: {
        "circle-color": "#404B62",
        "circle-opacity": 0.85,
        "circle-stroke-width": 1,
        "circle-stroke-color": "#0B0F17",
        // Area in proportion to the count, so a region with four times
        // as many looks twice as wide — the honest encoding. Clamped,
        // because Bayern's 1 433 against a median of 26 would otherwise
        // swallow half the continent.
        "circle-radius": [
          "interpolate",
          ["linear"],
          ["sqrt", ["get", "count"]],
          1,
          6,
          38,
          26,
        ],
      },
    });
  }
  if (!m.getLayer(REGION_COUNT)) {
    m.addLayer({
      id: REGION_COUNT,
      type: "symbol",
      source: REGION_SOURCE,
      layout: {
        "text-field": ["get", "label"],
        "text-font": CLUSTER_FONT,
        "text-size": 11,
        "text-allow-overlap": false,
      },
      paint: { "text-color": "#FFFFFF" },
    });
  }
}

/**
 * Where the map is looking, in the shape every rule in map-chunks takes.
 *
 * 🔴 One conversion from MapLibre's LngLatBounds, because three copies
 * of it were already drifting: `refresh` built one object, `publishCounts`
 * called the four getters inline for `data-bounds` and then called them
 * again for `data-in-view`. A count and the box it is supposedly inside
 * have to come from the same four numbers.
 */
function boundsOf(m: InstanceType<typeof MapLibreMap>): Bounds {
  const b = m.getBounds();
  return {
    west: b.getWest(),
    south: b.getSouth(),
    east: b.getEast(),
    north: b.getNorth(),
  };
}

/** Take the region circles away once real markers are on the map. */
function clearRegions(m: InstanceType<typeof MapLibreMap>) {
  for (const id of [REGION_COUNT, REGION_CIRCLE]) {
    if (m.getLayer(id)) m.removeLayer(id);
  }
  if (m.getSource(REGION_SOURCE)) m.removeSource(REGION_SOURCE);
}

/**
 * Hide the individual campsites, leaving the region circles alone.
 *
 * 🔴 Zooming back out used to leave the markers underneath. The
 * source keeps whatever was last set, so the map drew clusters AND the
 * circles that stand for the same campsites — measured: 5 circles over
 * 727 clustered campsites, with the status line saying "13,380
 * campsites in the regions in view" and the panel saying "Zoom in to
 * count campsites". Three encodings of one thing on one screen, two of
 * them counting it twice.
 *
 * The features are NOT thrown away, only un-drawn: `everything.current`
 * still holds them, so zooming back in costs no fetch.
 */
/**
 * How many campsite features we last put into the source.
 *
 * 🔴 WHAT WE PUT THERE, not what MapLibre holds. Reading the source's
 * private `_data` would be reading their internals; this is our own
 * statement, written by the only three places that call `setData` on
 * this source, and it is what lets a failure say which of two things
 * went wrong — see `publishRendered`.
 */
let sourceFeatures = 0;

export function setCampsiteFeatures(
  m: InstanceType<typeof MapLibreMap>,
  features: GeoJSON.Feature[],
): void {
  const source = m.getSource(SOURCE_ID) as GeoJSONSource | undefined;
  if (!source) return;
  source.setData({ type: "FeatureCollection", features });
  sourceFeatures = features.length;
}

function hideMarkers(m: InstanceType<typeof MapLibreMap>) {
  setCampsiteFeatures(m, []);
}

/** The drought grid as a picture, ready for MapLibre. */
interface DroughtImage {
  canvas: HTMLCanvasElement;
  coordinates: DroughtOverlay["coordinates"];
}

/**
 * CAMP-200: paint the grid onto a canvas and hand MapLibre the canvas.
 *
 * 🔴 CAMP-530: the picture is `paintSmoothOverlay`'s — smoothed for the eye.
 * Nothing reads it back: a campsite's class comes from `readingAt` on the
 * raw arrays (the page and the popup), never from these pixels.
 *
 * 🔴 Built from the SAME state the campsite page's panel reads — every
 * pixel is asked of `readingAt`, the function that applies the coverage
 * mask — and once per arrival of the data, not once per switch.
 *
 * 🔴 A CANVAS SOURCE, NOT AN IMAGE SOURCE WITH A `data:` URL. MapLibre
 * loads an image source with `fetch()`, and this site's Content Security
 * Policy has `connect-src 'self' …` and no `data:` there: the first
 * version of this layer (CAMP-163, PR #84) drew nothing on the production
 * build and left one console line to say why. `img-src` allows `data:`;
 * widening `connect-src` to let a fetch read a string we made ourselves
 * would be the wrong repair. A canvas source reads the canvas directly and
 * makes no request at all.
 */
function buildDroughtImage(overlay: DroughtOverlay): DroughtImage | null {
  const canvas = document.createElement("canvas");
  canvas.width = overlay.width;
  canvas.height = overlay.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.putImageData(
    new ImageData(
      overlay.data as unknown as Uint8ClampedArray<ArrayBuffer>,
      overlay.width,
      overlay.height,
    ),
    0,
    0,
  );
  return { canvas, coordinates: overlay.coordinates };
}

/**
 * CAMP-530: the picture is painted in a Web Worker (`drought-worker.ts`) and
 * comes back as a transferable buffer, so a phone is not frozen for seconds
 * when the layer is switched on. Any failure of the worker falls back to the
 * same painter on this thread (`paintOffThread`).
 */
async function buildDroughtImageOffThread(
  state: Extract<DroughtState, { kind: "current" }>,
  signal: AbortSignal,
): Promise<{ image: DroughtImage | null; painter: Painter }> {
  const { overlay, painter } = await paintOffThread(state, makeDroughtWorker, { signal });
  // 🔴 The page may have gone while the worker worked: no canvas for it.
  if (signal.aborted) throw new PaintAborted();
  return { image: buildDroughtImage(overlay), painter };
}

/**
 * CAMP-200: the drought picture, under the perimeters and the campsites.
 *
 * 🔴 Idempotent, and called both from `attach` (which runs on every
 * styledata, because setStyle drops every source and layer) and from
 * `drawDrought` (when the data arrives after the style did). Added BEFORE
 * the fire layers when they exist, so a burnt area is never hidden under a
 * colour wash, and nothing here can sit on top of a campsite: the question
 * this layer answers is about the place, and the place has to stay visible.
 */
function attachDrought(
  m: InstanceType<typeof MapLibreMap>,
  image: DroughtImage | null,
  visible: boolean,
) {
  if (!image) return;
  if (!m.getSource(DROUGHT_SOURCE)) {
    m.addSource(DROUGHT_SOURCE, {
      type: "canvas",
      canvas: image.canvas,
      coordinates: image.coordinates,
      // Static: read once. The default re-uploads the texture every frame.
      animate: false,
    });
  }
  if (!m.getLayer(DROUGHT_LAYER)) {
    m.addLayer(
      {
        id: DROUGHT_LAYER,
        type: "raster",
        source: DROUGHT_SOURCE,
        layout: { visibility: visible ? "visible" : "none" },
        paint: {
          // 🔴 The constant, never a number typed here: the legend's
          // swatches and `check-map-palette.mjs` both work out what a reader
          // sees from it, and a bare 0.65 was the one thing none of them
          // could read.
          "raster-opacity": DROUGHT_RASTER_OPACITY,
          // 🔴 CAMP-454: ЗГЛАДЖЕНО. Було `nearest`: клітинка 4,6 км малювалась
          // квадратом із сходинками — власник: «жахливо піксельно, у Windy
          // красиво і плавно». `linear` інтерполює між центрами клітинок;
          // у самому центрі колір той самий, що в легенді, тож контракт
          // палітри (check-map-palette.mjs) стоїть на центрах, а не на краях.
          // 🔴 CAMP-530: `linear` ЛИШАЄТЬСЯ, але тепер він робить інше. Межі
          // класів згладжено в самій картинці (`paintSmoothOverlay`: ×2, кожен
          // піксель одного класу), тож GPU розмиває лише шов в один піксель —
          // антиаліасинг, а не сходинки клітинок. Піксельні тести CAMP-319 і
          // «у правильному місці» проходять без зміни допусків.
          "raster-resampling": "linear",
          "raster-fade-duration": 0,
        },
      },
      // 🔴 CAMP-454: ПІД ПІДПИСАМИ ОСНОВИ. Перед першим символьним шаром
      // самої основи, а не наших — див. `map-layer-order.ts`.
      droughtBeforeId(m.getStyle().layers ?? [], OUR_LAYERS),
    );
  } else if (
    (m.getLayoutProperty(DROUGHT_LAYER, "visibility") === "visible") !== visible
  ) {
    // Only on a real change: this runs from `styledata`, and a style
    // change fires `styledata` again.
    m.setLayoutProperty(DROUGHT_LAYER, "visibility", visible ? "visible" : "none");
  }
}

/**
 * CAMP-200: `attachDrought`, for a caller that cannot know whether the
 * style has loaded.
 *
 * 🔴 NOT gated on `isStyleLoaded()`. That answers "is anything still being
 * fetched" — false while tiles are loading, which on a busy map is most of
 * the first seconds — and gating on it meant the first arrival of the data
 * could be skipped with no later event to retry it. What `addSource`
 * actually needs is the style DOCUMENT to have loaded, and it says so by
 * throwing; that one message is the only thing swallowed, because
 * `styledata` fires when the document arrives and `attach` then draws what
 * was skipped.
 */
function tryAttachDrought(
  m: InstanceType<typeof MapLibreMap>,
  image: DroughtImage | null,
  visible: boolean,
) {
  try {
    attachDrought(m, image, visible);
  } catch (e) {
    if (!(e instanceof Error) || !/not done loading/i.test(e.message)) throw e;
  }
}

/** Is the drought picture on the map, and showing, right now? Asked of the map, not remembered. */
/** CAMP-454: чи шар посухи під підписами основи — питаємо в стилю, а не памʼятаємо. */
function droughtUnderLabels(m: InstanceType<typeof MapLibreMap> | null): string {
  if (!m || !m.getLayer(DROUGHT_LAYER)) return "n/a";
  return underBaseLabels(m.getStyle().layers ?? [], OUR_LAYERS, DROUGHT_LAYER);
}

function droughtIsDrawn(m: InstanceType<typeof MapLibreMap> | null): boolean {
  return (
    !!m &&
    !!m.getLayer(DROUGHT_LAYER) &&
    m.getLayoutProperty(DROUGHT_LAYER, "visibility") === "visible"
  );
}

/**
 * CAMP-153: the burnt areas, as shapes rather than as a picture.
 *
 * 🔴 Two layers, not one. A filled polygon alone disappears at the zoom
 * most readers use: the median burnt area in the measured fortnight is
 * 12 ha, which is under a pixel across Europe. The outline carries a
 * minimum width, so a small fire is still a visible mark in the right
 * place — and the fill, when you zoom in, is the real perimeter.
 *
 * 🔴 Underneath the campsites, always. The question this layer answers is
 * "is there a fire near the place I am going", and the place has to stay
 * visible for the question to make sense.
 */
function attachFires(m: InstanceType<typeof MapLibreMap>) {
  if (!m.getSource(FIRE_SOURCE)) {
    m.addSource(FIRE_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
      // 🔴 NO SIMPLIFICATION, and this is what half of the layer hung on.
      //
      // The GeoJSON source runs every shape through geojson-vt, whose
      // default tolerance (0.375) DROPS any polygon smaller than the
      // tolerance at the tile's zoom. Measured 29.09.2026 on the real map
      // with the shipped 278 perimeters, asking MapLibre itself which
      // features it holds: at the opening zoom 138 of 278 were in no tile
      // at all — no fill, no outline, no hit line, nothing to click, and
      // the sentence under the map still counting them. The layer looked
      // like a sparse fortnight when it was half a fortnight. The largest
      // one dropped was 0.011° across, so this is not only the specks.
      //
      // At tolerance 0 nothing is dropped or simplified: 278 of 278 were
      // clickable at the opening zoom afterwards (same measurement). The
      // shapes are already rounded onto a ~110 m grid by the fetch script,
      // so there is little left to simplify; the whole file is 251 KB.
      tolerance: 0,
    });
  }
  if (!m.getLayer(FIRE_FILL)) {
    m.addLayer({
      id: FIRE_FILL,
      type: "fill",
      source: FIRE_SOURCE,
      paint: {
        // Burnt ground, not alarm red: the campsite markers are already
        // #C83D28, and two reds on one map is a reader guessing which is
        // which. This one reads as scorched earth and stays distinct.
        "fill-color": "#5B3A29",
        "fill-opacity": 0.55,
      },
    });
  }
  if (!m.getLayer(FIRE_LINE)) {
    m.addLayer({
      id: FIRE_LINE,
      type: "line",
      source: FIRE_SOURCE,
      paint: {
        "line-color": "#8A4B2A",
        // 🔴 Wide enough at low zoom to BE the mark, because the fill is
        // not one. Measured over the shipped 278 perimeters (512 px tiles,
        // as MapLibre draws them): at z6.2 the median is 0.7 px across and
        // 254 of 278 are under 3 px, so what a reader sees on the opening
        // view is this outline and nothing else. It narrows as the real
        // shape grows past it. (An earlier comment here said 0.31 px: it
        // had assumed 256 px tiles and was half the truth.)
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          4,
          3,
          10,
          2.5,
          14,
          2,
        ],
        "line-opacity": 0.95,
      },
    });
  }
  // 🔴 THE LAYER A READER CAN ACTUALLY CLICK.
  //
  // Click and cursor used to be bound to FIRE_FILL alone, and the numbers
  // say what that meant: at the zoom /map opens at, the median burnt area
  // is 0.7 px wide, 254 of 278 are under three and the largest is 8 px.
  // The e2e could not see it because its fixture was an 84 px square
  // clicked dead centre — the test was sized around the defect.
  //
  // So: a transparent line, wide enough to hit with a mouse or a thumb,
  // tapering once the perimeter itself is big enough to aim at. Invisible
  // but queryable — MapLibre hit-tests what is rendered, and a fully
  // transparent line still is.
  if (!m.getLayer(FIRE_HIT)) {
    m.addLayer({
      id: FIRE_HIT,
      type: "line",
      source: FIRE_SOURCE,
      paint: {
        "line-color": "#000000",
        "line-opacity": 0,
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          4,
          16,
          10,
          12,
          14,
          8,
        ],
      },
    });
  }
}

/**
 * The card shown when a burnt area is clicked.
 *
 * 🔴 Every sentence here is a report with a date on it, and none of them
 * is an instruction. "A fire was recorded here on 14 September" is
 * Copernicus's statement, which CC BY 4.0 lets us mirror with credit;
 * "do not drive here" would be ours, and no licence covers it and no
 * disclaimer repairs it (docs/road-hazard-sources.md §2).
 *
 * 🔴 DOM, not HTML, for the same reason as markerCard: place names come
 * from somebody else's database and are untrusted input.
 */
function fireCard(
  p: WildfireFeature["properties"],
  attribution: string,
): HTMLElement {
  const root = document.createElement("div");
  root.className = "ct-popup";

  const title = document.createElement("strong");
  title.className = "ct-popup-title";
  // Never invented: EFFIS leaves the commune blank on some records, and
  // "Unknown place" would be a claim of its own.
  title.textContent = p.place || `Burnt area in ${p.country}`;
  root.append(title);

  const when = document.createElement("p");
  when.className = "ct-popup-kind";
  const day = formatDay(p.date);
  when.textContent = day
    ? `Fire recorded ${day} — about ${p.hectares.toLocaleString("en-GB")} ha burnt`
    : `About ${p.hectares.toLocaleString("en-GB")} ha burnt`;
  root.append(when);

  const who = document.createElement("p");
  who.className = "ct-popup-empty";
  who.textContent = attribution;
  root.append(who);

  return root;
}

export default function CampsiteMap() {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<InstanceType<typeof MapLibreMap> | null>(null);
  const popup = useRef<InstanceType<typeof Popup> | null>(null);
  const [sourceId, setSourceId] = useState(DEFAULT_SOURCE_ID);
  // CAMP-221. Which countries the view is actually over, taken from the
  // chunk keys the map already loads (`country/region`), so the satellite
  // layer is offered by country without a new request or invented
  // geometry. Empty while the map is zoomed out: there are no chunks, and
  // nobody reads orthophotos at continent zoom.
  const [countriesInView, setCountriesInView] = useState<string[]>([]);
  const [satelliteOn, setSatelliteOn] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const tried = useRef<Set<string>>(new Set());
  const applied = useRef<string>(MAP_SOURCES[0].style);

  // CAMP-35. The whole collection, held once, and the filtered view of it.
  //
  // 🔴 The source is fed an object rather than the URL it used to be
  // given. MapLibre clusters when the SOURCE loads, so hiding features
  // with a layer filter leaves the counts computed over everything: a
  // bubble saying twelve that opens to three. Re-setting the data makes
  // it cluster the set the reader asked for.
  const everything = useRef<SpotFeature[]>([]);
  const drawn = useRef<SpotFeature[]>([]);
  // 🔴 Read from the URL at the first render, not in an effect.
  //
  // It was an effect, and the bug was subtle: the effect that WRITES the
  // query string also runs on mount, with the empty state, so it cleared
  // `?amenities=toilets` a tick before the effect that reads it ran.
  // Opening a shared filtered link showed all 1079 campsites and a clean
  // URL, with nothing to indicate anything had been dropped.
  //
  // Safe at render because this component is only ever loaded through
  // map-embed.tsx with `ssr: false`, so there is no server pass — the
  // guard is there for the day somebody changes that.
  const [filters, setFilters] = useState<MapFilterState>(() =>
    typeof window === "undefined"
      ? EMPTY_FILTERS
      : fromSearchParams(window.location.search, SPOT_TYPES, AMENITY_KEYS),
  );
  /**
   * Two scopes, named apart, because they answer different questions.
   *
   * 🔴 `shown` / `total` / `unknownExcluded` are over everything
   * FETCHED — the map's own bookkeeping, and what the specs use as a
   * barrier for "a chunk has arrived".
   *
   * 🔴 `inView*` are over the visible area, and they are what the
   * reader is shown. CAMP-133: a denominator that only makes sense if
   * you know how far somebody has panned is not a denominator.
   */
  const [tally, setTally] = useState({
    shown: 0,
    total: 0,
    unknownExcluded: 0,
    inViewShown: 0,
    inViewTotal: 0,
    inViewUnknownExcluded: 0,
    // CAMP-255: confirmed / forbidden / unknown over the visible area,
    // among the campsites that pass the OTHER filters — plus how many
    // those filters set aside, so the four add up to `inViewTotal`.
    inViewOvernight: { allowed: 0, forbidden: 0, unknown: 0, leftOut: 0 },
  });
  // CAMP-127: the table of contents, and which of its chunks are in hand.
  const index = useRef<RegionSummary[]>([]);
  const loaded = useRef<Set<string>>(new Set());
  /**
   * How many chunk fetches are in flight, across ALL refreshes.
   *
   * 🔴 `ready` has to mean "nothing is still coming", and it did not.
   * A `moveend` during a fetch starts a second refresh; if every key it
   * needs is already claimed its `missing` is empty, so it skips the
   * loop and falls straight through to `setDataState({kind:'ready'})`
   * while the first call is still downloading.
   *
   * Measured in the production build: `ready` was published with three
   * fetches outstanding and 7 of 14 chunks loaded — and it never went
   * back, because `loading` is only set when `missing` is non-empty. So
   * the reader was told the map was complete over a third of the data,
   * and the spec that waits on this attribute was comparing a
   * half-loaded map against a complete API answer.
   *
   * Claiming every key up front (the fix for the duplicate chunk) makes
   * the empty-`missing` case MORE common, so that fix needed this one.
   */
  const inFlight = useRef(0);
  /**
   * Which `refresh()` is the current one.
   *
   * 🔴 CAMP-175. `refresh` awaits the network in its detail branch and
   * then calls `clearRegions(m)`. Zoom out while that is in flight and
   * the WIDE branch draws the region circles first, the stale detail
   * branch wakes up afterwards and removes them — and nothing redraws,
   * so the map ends up showing neither markers nor circles and
   * `data-visible-regions` sits at 0.
   *
   * 🔴 An earlier draft of this comment said "measured in CI on all
   * five engines". There is no such number to point at:
   * `playwright.config.ts` declares six browser projects over three
   * engines — chromium, firefox and webkit — so "five engines" is
   * neither the projects nor the engines, and the run it referred to
   * cannot be named. The claim is gone rather than rounded; what the
   * behaviour rests on is the test below it, not a remembered figure.
   *
   * Bumped at every entry; a call whose token no longer matches has
   * been overtaken and must not touch the map.
   */
  const generation = useRef(0);
  /**
   * `publishDrawn`, reachable from outside the map effect.
   *
   * 🔴 The DRAWN numbers only — never the rendered ones, which are true
   * only after a paint. See the two functions for why they are two.
   *
   * 🔴 The counts were published ONLY on the map's `idle` event, and
   * `data-map-state` is set when fetching stops — two different moments.
   * So a reader of the attributes could get numbers from the idle
   * BEFORE the last chunk merged, while the state already said `ready`.
   *
   * Measured: a spec waited for `ready`, then read `data-in-view` as 36
   * where the API, the database and the chunk files all said 54 — the
   * missing 18 were one region that had arrived after the last idle.
   * The map on screen was correct; only its published description was
   * behind.
   */
  const publishRef = useRef<(() => void) | null>(null);
  /**
   * Chunks that failed and have not since succeeded.
   *
   * 🔴 `failures` was local to one `refresh` call, and that is not
   * enough. A call that fails publishes `failed`; a later call whose
   * `missing` is empty reaches the same tail with nothing to report and
   * publishes `ready` over it. The map then claims to be complete while
   * a region it could not fetch is absent, and nothing tries again
   * until the reader happens to move.
   *
   * Kept across calls and cleared per key on success.
   */
  const failedKeys = useRef<Map<string, string>>(new Map());
  /**
   * The one pending "try again when the style has loaded", as the
   * function that cancels it — never a bare boolean.
   *
   * 🔴 A flag and a listener are two facts, and they drifted. `settle()`
   * cleared `awaitingStyle` on ANY successful draw, including one from a
   * different refresh than the one that had registered the wait; the
   * listener stayed registered, and the next call was free to add a
   * second pair. Holding the canceller means clearing the wait and
   * removing the listener are the same act.
   */
  const awaitingStyle = useRef<(() => void) | null>(null);
  /**
   * Says whether the region layer is on the map, written the moment it
   * changes rather than at the next `idle`. See `publishRegionLayer`.
   */
  const publishRegionLayerRef = useRef<(() => void) | null>(null);
  const [dataState, setDataState] = useState<MapDataState>({ kind: "loading" });

  // CAMP-153. The fire layer's three pieces of state, kept apart on
  // purpose: what arrived, which layers the reader has on, and how many
  // of the fires fall inside what they are looking at.
  //
  // 🔴 `loading`, not `missing`, until the fetch has actually answered.
  // The two produce the same empty map and the reader cannot tell them
  // apart, so the sentence under the map has to.
  const [fireState, setFireState] = useState<WildfireState>({
    kind: "loading",
  });
  const fires = useRef<WildfireFeature[]>([]);
  const [firesHere, setFiresHere] = useState<number | null>(null);
  /**
   * The credit, as the feed itself spells it, for the popup.
   *
   * 🔴 A ref and not a constant in this file. CC BY 4.0 asks for credit to
   * whoever the data came from, and a string hard-coded here would keep
   * saying "Copernicus EFFIS" on the day the pipeline starts writing
   * something else — a licence breach that no test of ours would see,
   * because it would be testing the same constant. It travels with the
   * data, and `readFeed` refuses a feed that carries none.
   */
  const attributionRef = useRef("");
  /**
   * Which datasets are drawn.
   *
   * 🔴 Local state, deliberately not in the query string. The filters own
   * the URL through `toSearchParams`, which REPLACES it wholesale on every
   * tick of a checkbox — a `layers=` parameter written beside it would be
   * erased by the next filter change, and a shared link would silently
   * open with different layers from the one that was sent. Joining the two
   * is CAMP-122's job and it is not this card's to do badly.
   */
  const [layers, setLayers] = useState<LayerId[]>(() => DEFAULT_LAYERS());
  const firesOn = layers.includes("wildfire" as LayerId);
  const hazardsOn = layers.includes("hazards" as LayerId);
  const droughtOn = layers.includes("drought" as LayerId);

  // CAMP-200. The drought layer's state, kept apart in the same way.
  //
  // 🔴 `loading` until the file has actually answered, for the reason the
  // fire layer's is: "still fetching" and "we hold nothing" draw the same
  // empty map, and the sentence under it has to tell them apart.
  const [droughtStateNow, setDroughtStateNow] = useState<DroughtLayerState>({
    kind: "loading",
  });
  const droughtImage = useRef<DroughtImage | null>(null);
  const droughtBuilding = useRef(false);
  const droughtAbort = useRef<AbortController | null>(null);
  // The picture is on the canvas source: the panel may show its key only then.
  const [droughtPictureReady, setDroughtPictureReady] = useState(false);
  /** Whether the picture should be showing — read by `attach`, which runs on every styledata. */
  const droughtShown = useRef(false);
  const droughtAsked = useRef(false);
  const mounted = useRef(true);

  // One call, not five. The JSX below used to ask `satelliteFor()`
  // separately for the click, aria-pressed, aria-disabled, the class
  // and the notice — five chances for them to disagree about the same
  // frame, and the credit added on 11.10.2026 would have been a sixth.
  const satelliteSource = satelliteFor(countriesInView);

  const active = MAP_SOURCES.find((s) => s.id === sourceId) ?? MAP_SOURCES[0];

  // CAMP-454. Шухляда налаштувань (лише нижче lg) і повний екран.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const stage = useRef<HTMLDivElement>(null);

  /** Те, що розгортається: уся сітка сторінки (колонка + мапа), а не одне полотно. */
  const pageRoot = () =>
    stage.current?.closest<HTMLElement>("[data-map-page]") ?? null;

  const toggleFullscreen = () => {
    const root = pageRoot();
    if (!root) return;
    if (fullscreen) {
      if (document.fullscreenElement) void document.exitFullscreen();
      setFullscreen(false);
      return;
    }
    // 🔴 Fullscreen API, а запасний — CSS (`data-fullscreen`). iPhone Safari
    // не вміє розгортати елемент, і `requestFullscreen` там або відсутній,
    // або відхиляє обіцянку. Кнопка, що мовчки нічого не робить на телефоні,
    // гірша за відсутню — тож відмова не питає дозволу, а вмикає CSS.
    setFullscreen(true);
    if (root.requestFullscreen) {
      root.requestFullscreen().catch(() => {});
    }
  };

  const fullscreenSeen = useRef(false);
  useEffect(() => {
    const root = pageRoot();
    if (!root) return;
    // 🔴 Перший запуск (монтування) нічого не міняє — і `resize()` там давав
    // `movestart`, тобто `data-camera="moving"` на мапі, що нікуди не
    // рухалась (map-filters.spec: «the helper leaves the camera alone»).
    const first = !fullscreenSeen.current;
    fullscreenSeen.current = true;
    if (first && !fullscreen) return;
    if (fullscreen) root.dataset.fullscreen = "true";
    else delete root.dataset.fullscreen;
    const el = container.current;
    if (el) el.dataset.fullscreen = fullscreen ? "yes" : "no";
    // Полотно мусить дізнатись про новий розмір.
    const t = window.setTimeout(() => map.current?.resize(), 50);
    return () => window.clearTimeout(t);
  }, [fullscreen]);

  useEffect(() => {
    // Вихід клавішею Esc із нативного повного екрана — теж вихід.
    const onChange = () => {
      if (!document.fullscreenElement) setFullscreen(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // 🔴 Власного ResizeObserver немає навмисно: MapLibre вже стежить за
  // контейнером сам, а наш додатковий `resize()` на першому ж виклику
  // давав `movestart` — і `data-camera` ставав `moving` на мапі, що нікуди
  // не рухалась (map-filters.spec: «the helper leaves the camera alone»).

  // Created once. Changing the style afterwards goes through setStyle,
  // because re-creating the map would throw away the reader's position.
  useEffect(() => {
    if (!container.current || map.current) return;

    // 🔴 The constructor throws when the browser cannot give it a WebGL
    // context, and MapLibre needs one for everything it draws.
    //
    // Unhandled, that exception escapes into React's render and Next
    // replaces the ENTIRE page with "Application error: a client-side
    // exception has occurred" — including the country list underneath,
    // which is precisely the fallback that was supposed to make this
    // page survive without the map. One missing capability took out the
    // part that did not need it.
    //
    // It is not a theoretical browser either. This is exactly how the
    // page behaved in headless Firefox with no GPU, and the same is true
    // of a reader who has disabled WebGL or whose driver is
    // blocklisted.
    let m: InstanceType<typeof MapLibreMap>;
    try {
      m = new MapLibreMap({
        container: container.current,
        style: MAP_SOURCES[0].style,
        center: [INITIAL_VIEW.lng, INITIAL_VIEW.lat],
        zoom: INITIAL_VIEW.zoom,
        attributionControl: false,
      });
    } catch {
      setUnsupported(true);
      return;
    }
    map.current = m;
    // The camera has not moved yet. Written here so the attribute is never
    // simply absent — see `data-camera` below for what it promises.
    container.current.dataset.camera = "still";
    // 🔴 CAMP-486. «МАПА ЩЕ МАЛЮЄ» — ОКРЕМИЙ СИГНАЛ ВІД «КАМЕРА СТОЇТЬ»
    // І ВІД «ДАНІ ПРИЙШЛИ».
    //
    // Знімок `/map` падав за ТАЙМАУТОМ ЗНІМКА, а не за різницею:
    // Playwright робить кадри, доки два поспіль не збігаються, а
    // WebGL-полотно з плавним проявленням тайлів не збігається ніколи в
    // межах бюджету. У журналі це «Timeout 5000ms exceeded» без жодного
    // рядка про пікселі — порівняння навіть не починалось.
    //
    // `data-camera` про камеру, `data-map-state` про мережу. Жоден не
    // каже, чи полотно домалювалось. Тому третій: `render` вмикає,
    // `idle` вимикає — в MapLibre `idle` і означає «більше не малюю».
    container.current.dataset.painting = "yes";

    m.addControl(new NavigationControl({ showCompass: false }));
    // 🔴 No customAttribution here. OpenFreeMap's styles already declare
    // their own, and MapLibre appends ours to it rather than replacing
    // it, so the credit rendered twice on one line. It would also go
    // stale on switching, because the control is built once and the
    // source changes afterwards. The control shows whatever the current
    // style claims; the paragraph below the map is our own guarantee
    // that the credit is there even if a style ever omits it.
    m.addControl(new AttributionControl({ compact: true }));

    // 🔴 setStyle() discards every source and layer we added — they
    // belong to the old style object, not to the map. So the campsites
    // are (re)attached on every styledata event, not once on load.
    // Without this the points vanish the first time someone switches,
    // which looks like the data broke rather than the style changing.
    const attach = () => {
      // 🔴 First, so every campsite marker sits on top of every perimeter.
      // Also here rather than in its own effect because setStyle discards
      // sources and layers wholesale — the fire layer has to be restored
      // on each styledata exactly like the campsites, and the region
      // circles are in this file's history as the thing that was forgotten.
      // 🔴 The drought picture below the perimeters, and both below the
      // campsites — so it goes first. Restored here for the same reason:
      // setStyle discards it with everything else.
      attachDrought(m, droughtImage.current, droughtShown.current);
      // 🔴 Said again here, because this is the moment a picture that had
      // to wait for the style actually goes on the map.
      if (container.current) {
        container.current.dataset.droughtDrawn = droughtIsDrawn(m) ? "1" : "0";
        container.current.dataset.droughtUnderLabels = droughtUnderLabels(m);
      }
      attachFires(m);
      if (!m.getSource(SOURCE_ID)) {
        m.addSource(SOURCE_ID, {
          type: "geojson",
          // 🔴 Whatever is currently drawn, not the URL. setStyle drops
          // every source, so this runs again on each style change — and
          // reading the ref means switching the basemap keeps the
          // reader's filters instead of silently restoring all 1079.
          data: { type: "FeatureCollection", features: drawn.current },
          // CAMP-32. Clustering happens in the worker, over the whole
          // set, so the browser only ever draws what is on screen.
          cluster: true,
          // CAMP-222: one counter per type, accumulated in the worker,
          // so a cluster arrives already knowing what it is made of.
          clusterProperties: clusterCounts() as never,
          // Above this zoom the reader is looking at one area and wants
          // the individual sites, not a bubble.
          clusterMaxZoom: 11,
          clusterRadius: 48,
        });
      }

      if (!m.getLayer(CLUSTER_LAYER)) {
        m.addLayer({
          id: CLUSTER_LAYER,
          type: "circle",
          source: SOURCE_ID,
          filter: ["has", "point_count"],
          paint: {
            // CAMP-222. The number says how many; the colour says which
            // kind there are more of. One flat colour turned the country
            // view into identical grey circles.
            "circle-color": dominantColourExpression() as never,
            "circle-opacity": 0.9,
            // Size by how many sites are inside, so the shape of the
            // data is visible before anything is clicked.
            "circle-radius": [
              "step",
              ["get", "point_count"],
              15,
              10,
              20,
              50,
              26,
            ],
            "circle-stroke-width": 2,
            "circle-stroke-color": MARKER_STROKE,
          },
        });
      }

      if (!m.getLayer(COUNT_LAYER)) {
        m.addLayer({
          id: COUNT_LAYER,
          type: "symbol",
          source: SOURCE_ID,
          filter: ["has", "point_count"],
          layout: {
            "text-field": ["get", "point_count_abbreviated"],
            "text-font": CLUSTER_FONT,
            "text-size": 12,
            "text-allow-overlap": true,
          },
          paint: { "text-color": "#FFFFFF" },
        });
      }

      // CAMP-112. 🔴 ПІД МАРКЕРАМИ, ЗАВЖДИ. Питання, на яке відповідає
      // це кільце, — «чи варто туди їхати сьогодні»; питання, на яке
      // відповідає крапка, — «що це за місце». Друге не сміє зникнути
      // під першим.
      //
      // 🔴 Фільтр стартує ПОРОЖНІМ. Шар без даних, який малює все, на
      // секунду підсвітив би кожен кемпінг Європи.
      if (!m.getLayer(HAZARD_HALO)) {
        m.addLayer({
          id: HAZARD_HALO,
          type: "circle",
          source: SOURCE_ID,
          filter: ["in", ["get", "slug"], ["literal", []]],
          paint: {
            "circle-radius": [
              "interpolate",
              ["linear"],
              ["zoom"],
              5,
              7,
              12,
              12,
            ],
            "circle-color": HAZARD_COLOUR,
            "circle-opacity": 0.5,
            // 🔴 Та сама темна обводка, що й у маркерів, і це не стиль:
            // на сирій підкладці не проходить за контрастом НІЩО —
            // `roadCasing` валить і світле, і темне. Кільце несе форму,
            // заливці лишається 3:1 проти нього.
            "circle-stroke-width": 1.5,
            "circle-stroke-color": MARKER_STROKE,
          },
        });
      }

      if (!m.getLayer(POINT_LAYER)) {
        m.addLayer({
          id: POINT_LAYER,
          type: "circle",
          source: SOURCE_ID,
          filter: ["!", ["has", "point_count"]],
          paint: {
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 4, 12, 7],
            // 🔴 CAMP-222. This was `#C83D28`, which the design system
            // calls **Error** — every campsite on the map was painted in
            // the colour reserved for something being wrong.
            "circle-color": typeColourExpression() as never,
            "circle-stroke-width": 1.5,
            "circle-stroke-color": MARKER_STROKE,
          },
        });
      }
    };
    m.on("styledata", () => {
      attach();
      // 🔴 The region circles have to come back too.
      //
      // `attach` restores SOURCE_ID and the marker layers, because
      // setStyle drops every source — and the file already says so for
      // markers. The regions were added later and never joined that
      // guard: they live only inside `drawRegions`, which runs from
      // `refresh()`, which runs on `moveend`. Switching the basemap does
      // not move the map, so a reader zoomed out watched the circles
      // disappear under a sentence explaining what the circles mean, and
      // they stayed gone until they panned.
      //
      // `refresh()` redraws whichever of the two the current zoom calls
      // for, and costs no fetch — every chunk it needs is already in
      // `loaded`.
      void refreshRef.current();
      // 🔴 And the perimeters. `attachFires` re-creates the source empty,
      // so without this the fire layer silently emptied itself the first
      // time a reader changed the basemap — an empty fire layer being the
      // one thing this card exists to prevent.
      drawFiresRef.current();
    });

    // Clicking a cluster opens it, rather than doing nothing — the most
    // common complaint about clustered maps.
    const onClusterClick = async (e: {
      features?: MapGeoJSONFeature[];
      lngLat: { lng: number; lat: number };
    }) => {
      const feature = e.features?.[0];
      if (!feature) return;
      // A cluster standing inside a burnt area fires the fire card first
      // (see the registration order below). Opening the cluster is what the
      // reader asked for, so the card must not be left hanging where the
      // map used to be.
      popup.current?.remove();
      const source = m.getSource(SOURCE_ID) as GeoJSONSource | undefined;
      if (!source) return;
      const clusterId = feature.properties?.cluster_id as number;
      try {
        const zoom = await source.getClusterExpansionZoom(clusterId);
        const [lng, lat] = (feature.geometry as GeoJSON.Point).coordinates;
        m.easeTo({ center: [lng, lat], zoom });
      } catch {
        // A cluster id from a stale tile: zooming a little still helps.
        m.easeTo({
          center: [e.lngLat.lng, e.lngLat.lat],
          zoom: m.getZoom() + 2,
        });
      }
    };

    const onPointClick = (e: {
      features?: MapGeoJSONFeature[];
      lngLat: { lng: number; lat: number };
    }) => {
      const feature = e.features?.[0];
      if (!feature) return;
      popup.current?.remove();
      const [lng, lat] = (feature.geometry as GeoJSON.Point).coordinates;
      popup.current = new Popup({ offset: 12, maxWidth: "260px" })
        .setLngLat([lng, lat])
        // 🔴 DOM, not HTML. Campsite names come from OpenStreetMap,
        // which anyone may edit, so a name is untrusted input. Building
        // the card out of text nodes makes an injected `<script>` render
        // as the characters it is, with no escaping function to get
        // subtly wrong.
        .setDOMContent(
          markerCard(feature.properties as unknown as SpotProperties),
        )
        .addTo(m);
    };

    // CAMP-153. Clicking a burnt area says what Copernicus recorded and
    // when, with the credit the licence requires on the card itself —
    // not only under the map, because this is where a reader is looking
    // when they are deciding about one particular place.
    const onFireClick = (e: {
      features?: MapGeoJSONFeature[];
      lngLat: { lng: number; lat: number };
    }) => {
      const feature = e.features?.[0];
      if (!feature) return;
      popup.current?.remove();
      popup.current = new Popup({ offset: 12, maxWidth: "260px" })
        .setLngLat([e.lngLat.lng, e.lngLat.lat])
        .setDOMContent(
          fireCard(
            feature.properties as unknown as WildfireFeature["properties"],
            attributionRef.current,
          ),
        )
        .addTo(m);
    };

    const pointer = () => {
      m.getCanvas().style.cursor = "pointer";
    };
    const noPointer = () => {
      m.getCanvas().style.cursor = "";
    };

    // How many campsite slugs may be published for the tests to read.
    //
    // 🔴 A cap, because this is a DOM attribute on every reader's page,
    // not a debug channel. 200 slugs is about 5 KB; the whole of France in
    // view would be megabytes.
    const SLUG_LIST_CAP = 200;

    // 🔴 What is actually drawn right now, published on the container.
    //
    // Whether the map clusters is the criterion of this card, and it is
    // invisible to every ordinary assertion: the campsites live in a
    // WebGL canvas, so nothing about them reaches the DOM or the
    // accessibility tree. The alternative was to hang the map object on
    // `window` for the tests, which puts a handle on our internals into
    // every reader's browser. These two numbers say only what a person
    // looking at the screen can already see, and they are the first
    // thing worth knowing when the map misbehaves.
    // 🔴 CAMP-133: two groups, two moments of truth, two functions.
    //
    // Everything below `publishDrawn` is derived from `drawn.current` —
    // the set this component decided to draw. It is true the instant
    // that set changes.
    //
    // Everything in `publishRendered` is derived from
    // `queryRenderedFeatures` — what MapLibre has actually put on the
    // canvas. It is true only after a render, and clustering happens in
    // a worker, so it is not true when the data changes.
    //
    // 🔴 They were one function, and I called it from `applyFilterState`
    // so the in-view count would stop being stale. Measured: that one
    // call wrote a correct `data-in-view` of 2 456 and a false
    // `data-clustered-total` of 0 in the same instant, because nothing
    // had been rendered yet. On CI that made
    // "clusters are recounted when filtering" read a zero it was never
    // meant to see: the poll before it is satisfied by 0 (0 ≤ anything)
    // and the assertion after it demands more than 0.
    //
    // A count of what is on screen may only be written by the event
    // that says the screen has been painted.
    const publishRendered = () => {
      const el = container.current;
      if (!el) return;
      const rendered = (layer: string) =>
        m.getLayer(layer) ? m.queryRenderedFeatures({ layers: [layer] }) : [];
      const points = rendered(POINT_LAYER);
      const clusters = rendered(CLUSTER_LAYER);
      el.dataset.visibleClusters = String(clusters.length);
      el.dataset.visiblePoints = String(points.length);
      // 🔴 And the region circles, for the same reason.
      //
      // `drawRegions` is the one call that has to wait for the style,
      // so it is the one that can be quietly skipped and never retried.
      // Without a number for it, a test can only prove that nothing
      // threw — not that the circles arrived.
      el.dataset.visibleRegions = String(rendered(REGION_CIRCLE).length);
      // 🔴 DRAWN is not the same question as RENDERED, and CAMP-175 turns
      // on telling them apart.
      //
      // `visibleRegions` counts features MapLibre has painted. Zero can
      // mean two completely different things: `drawRegions` never ran —
      // deferred behind `whenDrawable` and never retried — or it ran,
      // added the layer, and the features are simply not on screen.
      // Those have different fixes, and from a test that sees only the
      // count they are the same failure.
      //
      // So the layer's existence is published beside the count. It costs
      // one `getLayer` per idle and it is the difference between a
      // diagnosis and a guess.
      el.dataset.regionLayer = m.getLayer(REGION_CIRCLE) ? "on" : "off";

      // 🔴 WHAT THE SOURCE HOLDS, beside what the screen shows — and the
      // two are different questions that have looked identical for three
      // CI rounds.
      //
      // `map-filters.spec.ts:918` keeps reading 2 points and 3 clusters
      // in a view where `hideMarkers` has emptied the campsite source.
      // That has exactly two causes and no test can tell them apart:
      // the source was never emptied (or was refilled), or it was
      // emptied and nothing republished the counts afterwards. Guessing
      // between them has cost three runs, which is two more than asking.
      el.dataset.sourceFeatures = String(sourceFeatures);

      // CAMP-35: how many campsites the bubbles claim to contain, plus
      // the ones drawn individually.
      //
      // 🔴 This is what makes "the filter really re-clustered" checkable.
      // MapLibre clusters when the SOURCE loads, so hiding a LAYER would
      // leave every bubble still counting campsites that are no longer
      // drawn — twelve on the circle, three when you click it. Comparing
      // this sum against the filtered total catches exactly that, and
      // nothing else on the page can: the numbers live in a WebGL canvas.
      el.dataset.clusteredTotal = String(
        clusters.reduce(
          (sum, c) => sum + Number(c.properties?.point_count ?? 0),
          points.length,
        ),
      );

      // Where the first campsite currently sits on screen, in container
      // pixels. Same reasoning as the counts: a marker's position is
      // knowable only by asking the map, and this is what tells us
      // whether a click landed on one.
      const first = points[0];
      if (first) {
        const [lng, lat] = (first.geometry as GeoJSON.Point).coordinates;
        const at = m.project([lng, lat]);
        el.dataset.pointAt = `${Math.round(at.x)},${Math.round(at.y)}`;
      } else {
        delete el.dataset.pointAt;
      }
    };

    const publishDrawn = () => {
      const el = container.current;
      if (!el) return;

      // 🔴 CAMP-127: the viewport, and how many of OUR features are in it.
      //
      // The map used to hold every campsite on earth, so a test could
      // compare it against the API asking for the whole world. It now
      // holds the regions in view, so the comparison has to be scoped —
      // and the scope has to come from the map itself, because only the
      // map knows where it is looking. Published together so the two can
      // never describe different moments.
      const view = boundsOf(m);
      el.dataset.bounds = [view.west, view.south, view.east, view.north]
        .map((n) => n.toFixed(6))
        .join(",");
      // 🔴 WHICH campsites, not only how many \u2014 capped, so this can
      // never become a megabyte of DOM attribute.
      //
      // The spec that compares the map against the API could only say
      // "5 against 3", which names nothing a person can go and look at.
      // The slugs are already public: every one of them is a URL on
      // this site, and each is drawn on screen right now.
      // 🔴 One definition of "in view", shared with the panel's count.
      // This filter was written out by hand here — twice, in the same
      // function, for the list and for the number — while the panel used
      // a third rule of its own. `withinView` is now the only copy.
      const inside = withinView(drawn.current, view);
      // 🔴 Every campsite has a slug, including the 135 with no
      // region and therefore no page — for those it is `path` that is
      // null, not `slug`. An earlier comment here claimed otherwise and
      // the spec was written to match it, so a correct map failed the
      // comparison in any viewport holding one of them.
      //
      // 🔴 A sentinel, not an empty string, when there are too many
      // to list. Empty reads as "none in view", and a spec comparing
      // the map with the API then reported "map 0, API 125" — a
      // frightening number that meant only that the cap had been hit.
      el.dataset.inViewSlugs =
        inside.length <= SLUG_LIST_CAP
          ? inside.map((f) => f.properties.slug).join(",")
          : "(capped)";

      el.dataset.inView = String(inside.length);
    };
    // 🔴 `idle` is the only writer of the rendered numbers, and it
    // writes the drawn ones too so the pair always describes one moment.
    m.on("idle", () => {
      publishDrawn();
      publishRendered();
      // CAMP-486: полотно домалювалось — знімок можна робити.
      if (container.current) container.current.dataset.painting = "no";
    });

    // 🔴 ЗАПИС ЛИШЕ НА ЗМІНУ, А НЕ НА КОЖЕН КАДР. `render` спрацьовує
    // десятки разів на секунду; писати в DOM щоразу означало б додати
    // роботи саме там, де ми її міряємо.
    m.on("render", () => {
      const el = container.current;
      if (el && el.dataset.painting !== "yes") el.dataset.painting = "yes";
    });

    // 🔴 AND AGAIN WHEN A SOURCE HAS FINISHED CHANGING, because `idle`
    // alone published numbers from the frame before.
    //
    // Three CI rounds were spent guessing at this one. The diagnostic
    // that settled it printed `0/3 (src=0)` and `2/3 (src=0)`: the
    // campsite source was EMPTY — `hideMarkers` had done its work — and
    // `queryRenderedFeatures` was still answering with markers. So the
    // counts were not wrong about the source; they were taken before the
    // map had repainted, and no later `idle` came to correct them. The
    // test then polled a still map for twenty seconds and read the same
    // stale pair every time.
    //
    // `sourcedata` with `isSourceLoaded` is the event that says the data
    // behind those pixels has actually changed, which is exactly when
    // the count of painted features can differ from the last one.
    // 🔴 AND IT MUST BE CHEAP, because `sourcedata` is a frequent event.
    //
    // The first version called `publishRendered` — and therefore
    // `queryRenderedFeatures` — on every one of them. CI stopped
    // reporting a wrong number and started TIMING OUT on four browsers:
    // an expensive read on a hot event is its own kind of wrong answer.
    //
    // So the handler does nothing unless what we put in the source has
    // actually changed since the last time we published. That is one
    // integer comparison per event, and it fires exactly on the
    // transition this exists for — the moment `hideMarkers` empties the
    // source, or a chunk fills it.
    let publishedFor = -1;
    m.on("sourcedata", (e) => {
      if (e.sourceId !== SOURCE_ID || !e.isSourceLoaded) return;
      if (sourceFeatures === publishedFor) return;
      publishedFor = sourceFeatures;
      publishDrawn();
      publishRendered();
    });
    // 🔴 On demand, the DRAWN ones only: the moment the set we decided
    // to draw changes, that count is true and the rendered one is not.
    publishRef.current = publishDrawn;

    // 🔴 CAMP-169: say that the camera is moving THE INSTANT it starts.
    //
    // Every number published on this container describes the view at the
    // last time it was computed, and that is recomputed at `moveend`. For
    // the length of an ease — about 500 ms after a click on the zoom
    // control — the counts and the bounds belong to the view the reader
    // has just left, and `data-map-state` says `ready` all the while,
    // because it is about FETCHES and nothing is being fetched.
    //
    // Written straight to the DOM and synchronously, not through React
    // state: a state write would commit a task later, and a spec that
    // clicked the control and read the attribute at once would see the
    // `still` of the moment before the click. The `still` that answers it
    // is written after a commit — see the effect on `[tally, dataState]`.
    m.on("movestart", () => {
      if (container.current) container.current.dataset.camera = "moving";
    });

    // 🔴 CAMP-127: the map now fetches what is in view, so moving it is
    // a data event and not only a rendering one. `moveend` rather than
    // `move`: one fetch when the reader stops, not sixty while they drag.
    m.on("moveend", () => {
      void refreshRef.current();
      // 🔴 The fire sentence counts what is in THIS view, so it is only
      // true until the reader moves. Recomputed here rather than left to
      // go quietly wrong — "none of them is in this view" said over a
      // view that now holds four is the same class of lie as an empty map.
      drawFiresRef.current();
    });

    // 🔴 The fire FIRST, and that order is the whole point.
    //
    // MapLibre fires every layer-scoped click handler whose features are
    // under the cursor, so a campsite standing inside a burnt area fires
    // both. Whichever handler runs LAST owns `popup.current`, and the
    // campsite is what the reader aimed at — it is the marker drawn on
    // top. Registering the fire first makes the popup follow the drawing
    // order instead of the registration order.
    //
    // 🔴 BOTH fire layers, by design and not by accident. `FIRE_HIT` is the
    // wide invisible line that makes a 0.7 px perimeter something a thumb
    // can find; `FIRE_FILL` is the inside of a perimeter big enough to have
    // one. Binding only the line (the first repair of the "unclickable
    // layer" defect) fixed the small fires and broke the large ones — a
    // click in the middle of a 4 200 ha burnt area found nothing — and the
    // e2e that clicks dead centre failed on every engine. One registration
    // with both ids, so a click on the outline of a big perimeter (which
    // hits the line AND the fill) opens one card, not two.
    m.on("click", FIRE_CLICK_LAYERS, onFireClick);
    m.on("click", CLUSTER_LAYER, onClusterClick);
    m.on("click", POINT_LAYER, onPointClick);
    for (const layer of [CLUSTER_LAYER, POINT_LAYER, ...FIRE_CLICK_LAYERS]) {
      m.on("mouseenter", layer, pointer);
      m.on("mouseleave", layer, noPointer);
    }

    return () => {
      popup.current?.remove();
      m.remove();
      map.current = null;
    };
  }, []);

  // CAMP-127: the index first, then the chunks the reader is looking at.
  //
  // 🔴 This used to be one fetch of one file. That file carried every
  // campsite on earth, capped at 20 000 — and on 24.09.2026 the EU-27
  // import took us to 61 521, the cap fired, and the map served a 500.
  // Its own comment had predicted the day: "the map calls the same
  // endpoint per viewport instead of reading this file".
  //
  // 🔴 And the failure was SILENT, which was worse than the outage. The
  // old catch swallowed it with a comment saying an empty map "still
  // renders honestly" — and it does not. Seen on screen: the request
  // answered 500 and the panel read "0 campsites", which any reader
  // reads as "there are none here". Every failure below is said out
  // loud, because an empty map is the one thing that must never be
  // quiet.
  useEffect(() => {
    let cancelled = false;
    void fetch(INDEX_URL)
      .then((r) =>
        r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)),
      )
      .then((regions: RegionSummary[]) => {
        if (cancelled) return;
        if (!Array.isArray(regions) || regions.length === 0) {
          // 🔴 An empty index is a broken build, not an empty continent.
          setDataState({
            kind: "failed",
            what: "the index is empty",
            loaded: 0,
          });
          return;
        }
        index.current = regions;
        void refresh();
      })
      .catch((err: Error) => {
        if (!cancelled)
          setDataState({ kind: "failed", what: err.message, loaded: 0 });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Fetch what the current viewport needs, and say what is happening.
   *
   * 🔴 Chunks are never discarded once fetched. A reader who pans away
   * and back should not pay twice, and the memory cost is bounded by how
   * much of Europe one person looks at in a sitting.
   */
  const refresh = async () => {
    const mine = ++generation.current;
    const m = map.current;
    if (!m || index.current.length === 0) return;

    // 🔴 Drawing the region circles waits for the style. Saying what is
    // happening does not.
    //
    // `addSource` and `addLayer` run MapLibre's `_checkLoaded()` and
    // THROW — "Style is not done loading" — and `drawRegions` calls
    // both. The index is a local static file and the style is a remote
    // document, so on a normal page load the index wins and this ran
    // first: measured on a production build, every single load of /map
    // threw `Uncaught (in promise) Error: Style is not done loading` out
    // of `drawRegions`.
    //
    // It LOOKED harmless, which is the dangerous part. The `styledata`
    // handler re-runs `refresh()`, so the circles appeared anyway — the
    // first paint was resting on winning a race, and on a slow
    // connection there is no reason to think we win it.
    //
    // 🔴 But ONLY this call is deferred, and the first version of this
    // fix deferred the whole of `refresh`. That would have left the
    // panel reading "Counting campsites…" for as long as a third-party
    // style took to arrive — trading an uncaught error for the exact
    // symptom that is currently failing CI on unrelated pull requests.
    // Nothing else in here needs the style: `getBounds` and `getZoom`
    // are the camera, and `getSource`/`getLayer` answer `undefined`
    // rather than throwing.
    //
    // Waiting on `idle` rather than `styledata`: styledata fires for
    // every sprite and glyph load and can fire with the style still not
    // loaded, while `idle` means the map has nothing left in flight.
    // One pending retry at a time, so a reader dragging the map during
    // a slow style load does not stack up listeners.
    /**
     * Say whether the region layer is on the map, the instant it changes.
     *
     * 🔴 SEPARATE FROM `publishRendered`, AND THAT IS THE POINT.
     *
     * `data-region-layer` had exactly one writer, `publishRendered`, and
     * that runs only on `idle`. So the deferred path could finish
     * correctly — style arrives, `attempt` fires, `drawRegions` adds the
     * layer — and leave the attribute reading `off` until something else
     * moved the map. Nothing does: the reader has stopped zooming and
     * the test is polling a still map. CI reported `layer: "off"` with
     * `data-region-error` null, which is this exact state and not the
     * missing draw it reads as.
     *
     * The EXISTENCE of a layer is knowable the moment it is added;
     * `data-visible-regions` is a count of pixels and still belongs to
     * `idle` alone, which is why these are two attributes and not one.
     */
    const publishRegionLayer = () => {
      const el = container.current;
      if (el) el.dataset.regionLayer = m.getLayer(REGION_CIRCLE) ? "on" : "off";
    };
    publishRegionLayerRef.current = publishRegionLayer;

    /**
     * Draw now if the style will allow it, and keep trying if not.
     *
     * 🔴 IT NO LONGER ASKS `isStyleLoaded()`, AND THAT WAS THE BUG —
     * read out of MapLibre's own source, not guessed:
     *
     *   `addSource`/`addLayer` call `_checkLoaded()`, which throws
     *   "Style is not done loading." on `!style._loaded` ALONE
     *   (maplibre-gl-dev.mjs:15007).
     *
     *   `map.isStyleLoaded()` is `style.loaded()`, which is that AND
     *   `Object.keys(this._updatedSources).length === 0` AND every tile
     *   manager loaded AND `imageManager.isLoaded()` (:14960).
     *
     * So the gate was strictly stronger than the operation it guarded.
     * A map whose sprite never arrives, or whose GeoJSON source is
     * being updated — which is what the campsite layer does on every
     * pan — reports false for ever, `awaitingStyle` stays true, and the
     * circles are never drawn. CI said precisely that, once the
     * diagnosis was printable:
     *
     *   layer=off style-loaded=no awaiting-style=yes state=wide error=unset
     *
     * A condition standing in for an operation drifts from it. This
     * performs the operation and reads the answer: the only thing that
     * knows whether the style is ready is the style.
     */
    const whenDrawable = (draw: () => void) => {
      const say = () => {
        const el = container.current;
        if (!el) return;
        // Kept for the diagnosis, no longer a gate: the pair
        // `style-loaded=no awaiting-style=yes` is how the old gate's
        // failure reads, and it has to stay legible if it returns.
        el.dataset.styleLoaded = m.isStyleLoaded() ? "yes" : "no";
        el.dataset.awaitingStyle = awaitingStyle.current ? "yes" : "no";
      };

      /** Drew it, or said why not. Only a half-loaded style is retried. */
      const tryDraw = (): "drawn" | "wait" | "failed" => {
        const el = container.current;
        try {
          draw();
          if (el) delete el.dataset.regionError;
          return "drawn";
        } catch (err) {
          const message = (err as Error)?.message ?? String(err);
          // 🔴 Anything that is NOT the style still loading is a real
          // failure and is said out loud. `refresh` is async and runs
          // as a floating promise, so such an exception otherwise left
          // no layer, no message and no failed test — only a map
          // missing its circles.
          if (/not done loading/i.test(message)) return "wait";
          if (el) el.dataset.regionError = message.slice(0, 120);
          return "failed";
        }
      };

      const settle = () => {
        // Cancels whatever wait is outstanding, whoever registered it:
        // a draw that has succeeded makes every pending retry pointless.
        awaitingStyle.current?.();
        awaitingStyle.current = null;
        publishRegionLayer();
        say();
      };

      const first = tryDraw();
      if (first !== "wait") {
        settle();
        return;
      }

      say();

      // 🔴 A listener that STAYS until it resolves, on both events that
      // can mean the style moved. `once('idle')` was the earlier bug:
      // this is registered at the end of a `moveend`, which is exactly
      // when the map is settling, so the transition can be spent before
      // the listener exists — and `once` then waits for one that never
      // comes again while nothing moves.
      //
      // 🔴 AND IT RE-ASKS THE BRANCH RATHER THAN REPLAYING `draw`.
      //
      // `draw` was built by the wide branch of ONE refresh. The reader
      // can zoom in while we are waiting for the style, and a version
      // of this that simply called `draw()` later would put the region
      // circles on top of the markers — a decision from a view that no
      // longer exists. I wrote that version, and `map-filters.spec.ts`
      // caught it: with the map back in the wide view it still counted
      // markers on screen.
      //
      // So the retry re-enters `refresh`, exactly as the first version
      // of this deferral did. The fresh call picks its own branch and
      // calls `whenDrawable` again with a `draw` that belongs to the
      // view the map is in now; `awaitingStyle` is cleared first, so
      // that call is free to register a new wait if the style is still
      // not ready.
      // 🔴 AND IT IS SCHEDULED ON AN EVENT, NEVER FROM HERE. See
      // `lib/retry-on-event.ts`: the version of this line that read
      // `queueMicrotask(attempt)` froze the tab outright — the retry
      // re-enters `refresh`, which queues another microtask, and
      // microtasks queued inside a microtask drain in the same
      // checkpoint, so the style's own callback can never run. Measured
      // at 200 001 re-entries without yielding. Every map spec stayed
      // green, because they stub the style and never take this path.
      // 🔴 AND IT BELONGS TO THIS REFRESH ONLY. `mine` is the generation
      // stamped at the top of this call; if a later refresh has started
      // since, this wait was asked for by a view that no longer exists
      // and must not drag the map back through another `refresh`.
      //
      // Without this the retry outlives its view and perturbs the next
      // one: CI went from clean to `1 flaky` on
      // `map-filters.spec.ts:918`, which polled for twenty seconds and
      // kept reading 2 points and 3 clusters in a view that should have
      // had none. #110, the same suite without this change, reported no
      // flaky tests at all.
      // 🔴 REPLACES any outstanding wait rather than riding on it. See
      // `askStyleWait` for the lost wake-up that the earlier
      // `if (awaitingStyle.current) return;` produced, and for the
      // measurement that found it.
      askStyleWait(
        awaitingStyle,
        (fire) => retryOnEvent(m, fire),
        mine,
        () => generation.current,
        say,
        () => void refreshRef.current(),
      );
    };

    const view = boundsOf(m);

    // Too wide, or too heavy, for markers. The index already holds the
    // counts, so this costs nothing and still answers "how many are
    // down there".
    //
    // 🔴 Too HEAVY, not too many. See VIEW_BUDGET_BYTES: the old bound
    // counted chunks, let a 1.96 MB view through and refused one
    // weighing 0.06 MB.
    const detail = m.getZoom() >= DETAIL_ZOOM;
    const { keys, tooMany } = detail
      ? chunksInView(index.current, view)
      : { keys: [] as string[], tooMany: true };

    // CAMP-221. The chunk key is `country/region`, so the countries on
    // screen are already known here — no extra request, and no bounding
    // box of my own invention. Empty when the view is too wide for
    // chunks, which is also when a satellite layer would be useless.
    setCountriesInView(
      detail && !tooMany
        ? [...new Set(keys.map((k) => k.split("/")[0]))].sort()
        : [],
    );

    if (!detail || tooMany) {
      setDataState({ kind: "wide", count: countInView(index.current, view) });
      hideMarkers(m);
      // 🔴 CAMP-169: this branch publishes too, and says the truth.
      //
      // It returned without publishing, unlike the detail branch below,
      // so `data-bounds` and `data-in-view` stayed those of the PREVIOUS
      // view until the map next idled — while the effect on
      // [tally, dataState] had already written `still`. That made the
      // comment on `data-camera` false in exactly the branch a full
      // database opens in.
      //
      // And "drawn in view" is nothing here: the markers were just taken
      // off the map, so the drawn set is emptied first. Left alone it held
      // whatever the last detail view had drawn, and this call would have
      // published those as being in a view that shows region circles.
      drawn.current = [];
      publishRef.current?.();
      whenDrawable(() => drawRegions(m, index.current));
      return;
    }

    const missing = keys.filter((k) => !loaded.current.has(k));
    if (missing.length > 0) setDataState({ kind: "loading" });

    // 🔴 EVERY key is claimed before the first await, not each one
    // when its turn comes.
    //
    // Marking inside the loop looked equivalent and was not. With
    // missing = [X, Y]: this call claims X and awaits it, and while it
    // waits a second `moveend` starts another refresh. That one sees Y
    // still unclaimed, fetches it and appends it. The first call then
    // reaches Y, finds it already in `loaded` — but it is iterating its
    // own list, so it fetches and appends Y a SECOND time.
    //
    // The result is a campsite drawn twice. Found by the spec that
    // compares the map with the API: `spot-n9908191538` appeared twice
    // in one viewport where the API returned it once, and it lives in
    // exactly one chunk (hr/zadarska) — so nothing but this loop could
    // have produced the second copy.
    for (const key of missing) loaded.current.add(key);

    // 🔴 Several at a time, in the order the keys came in.
    //
    // This awaited each fetch before starting the next, which is one
    // round trip per chunk laid end to end. Measured 27.09.2026 by
    // driving the real index over 5 520 detail-zoom windows: of the
    // 5 212 the byte budget admits, the median needs 6 chunks, the 99th
    // percentile 57 and the worst 127 — so a reader in a region-dense
    // corner waited on 127 round trips, one after another, for files
    // whose median is 6 kB. CI has already seen the end of that: a
    // webkit run left the panel on "Counting campsites…" past a
    // five-second assertion.
    //
    // 🔴 Six, and bounded rather than unleashed. Over HTTP/1.1 six is
    // the per-host connection limit, so anything larger queues in the
    // socket pool where we cannot see it; over HTTP/2 there is no such
    // limit, and firing 127 requests at once would simply take the
    // bandwidth away from the basemap tiles the reader is also waiting
    // for. Bounded is the only shape that behaves the same on both.
    //
    // 🔴 The order still matters — `chunksInView` returns the centre of
    // the screen first, and the workers take keys off the front — but
    // `everything` is appended to by whichever finishes first, so the
    // ARRIVAL order is no longer the request order. Nothing downstream
    // depends on it: `applyFilters` and `withinView` both run over the
    // whole array, and the map clusters the set rather than the
    // sequence.
    const CHUNK_CONCURRENCY = 6;
    let next = 0;
    const fetchWorker = async () => {
      for (;;) {
        const i = next++;
        if (i >= missing.length) return;
        const key = missing[i];
        inFlight.current += 1;
        try {
          const res = await fetch(chunkUrl(key));
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const collection = (await res.json()) as { features?: SpotFeature[] };
          failedKeys.current.delete(key);
          // 🔴 push, not a fresh array per chunk. Rebuilding
          // `everything` on every arrival is quadratic in the number of
          // chunks, and it also loses features appended by a concurrent
          // refresh between the read and the write — which is precisely
          // the class of bug the claim-every-key-up-front comment above
          // exists for, one level down.
          everything.current.push(...(collection.features ?? []));
        } catch (err) {
          loaded.current.delete(key);
          failedKeys.current.set(key, (err as Error).message);
        } finally {
          inFlight.current -= 1;
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(CHUNK_CONCURRENCY, missing.length) }, () =>
        fetchWorker(),
      ),
    );

    // 🔴 `clearRegions` calls removeLayer/removeSource, which check the
    // style too — but it only calls them when `getLayer`/`getSource`
    // already found something, and those do not check. Something can
    // only be there because `drawRegions` put it there, which needs a
    // loaded style; and `setStyle` discards it, so mid-swap there is
    // nothing to find. So this needs no guard, and the reason is a
    // property rather than luck.
    // 🔴 Overtaken while we were waiting on the network? Then the map
    // belongs to a later call, and THIS ONE CALL would undo its work.
    // See `generation`.
    //
    // 🔴 The guard covers `clearRegions` and nothing else, and the
    // narrowness is the whole point. Review measured the wide version —
    // a bare `return` here — by lifting this function into Node and
    // interleaving two `moveend`s: every overtaken call also skipped
    // the block below, so the LAST refresh standing announced nothing
    // and `dataState` stayed `loading` for good, with the chunk it had
    // just fetched sitting in `everything.current` undrawn. Only the
    // next pan or filter change cleared it.
    //
    // The two lines after it are safe to run twice by construction:
    // `applyFilterState` reads `everything.current` and
    // `filtersRef.current` — the shared, newest state, never this
    // call's — and it touches the campsite source, while `clearRegions`
    // touches the REGION layers. And `inFlight.current === 0` below is
    // already the "last one standing" test, which is a stronger
    // statement than "nobody overtook me": an overtaken call either
    // sees work still in flight and stays quiet, or is the one left to
    // speak.
    if (mine === generation.current) {
      clearRegions(m);
      // 🔴 The removal is announced for the same reason the addition is:
      // `data-region-layer` must describe the map as it is, not as the
      // last `idle` found it. Taking the circles away and leaving the
      // attribute reading `on` is the same lie in the other direction,
      // and the zoom-back-in half of CAMP-175's test asks exactly that.
      publishRegionLayerRef.current?.();
    }

    applyFilterState(filtersRef.current);

    // 🔴 Only the LAST refresh standing may say the map is ready.
    // Anything else is a claim about work another call is still doing.
    if (inFlight.current === 0) {
      // 🔴 Republish BEFORE announcing readiness, so the numbers a
      // reader (or a test) sees alongside `ready` describe the data
      // that is now drawn.
      //
      // `applyFilterState` above publishes too, for its own reason —
      // the drawn set changed. This one is about ORDER: nothing may
      // read `ready` next to a count from before the last chunk landed.
      // Two calls, two guarantees, and neither is safe to drop.
      publishRef.current?.();
      // 🔴 Only chunks the reader is LOOKING at count as a failure.
      //
      // A region that failed and has since been panned away from must
      // not keep the current view marked broken — that would tell the
      // reader this map is incomplete because of something off screen.
      // It stays in `failedKeys`, so panning back reports it again.
      const stillWrong = keys.filter((k) => failedKeys.current.has(k));
      setDataState(
        stillWrong.length > 0
          ? {
              kind: "failed",
              what: `${stillWrong[0]}: ${failedKeys.current.get(stillWrong[0])}`,
              loaded: everything.current.length,
            }
          : { kind: "ready" },
      );
    }
  };

  // 🔴 The same reason `filtersRef` exists: the map effect runs once, so
  // it must not close over the first render's `refresh`.
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  /**
   * CAMP-153: put the perimeters we hold on the map, and say how many of
   * them the reader can see.
   *
   * 🔴 One function for both, because the shapes on the canvas and the
   * number in the sentence under it must describe the same moment. This
   * file's own history is the argument: the counts were published on
   * `idle` while the state was published when fetching stopped, and a
   * reader — and a spec — got numbers from two different instants.
   *
   * 🔴 Switching the layer off empties the SOURCE rather than hiding the
   * layer, so the count and the canvas cannot disagree either.
   */
  const drawFires = () => {
    const m = map.current;
    if (!m) return;
    const source = m.getSource(FIRE_SOURCE) as GeoJSONSource | undefined;
    if (!source) return;
    const shown = firesOn && fireState.kind === "fresh" ? fires.current : [];
    source.setData({
      type: "FeatureCollection",
      features: shown as unknown as GeoJSON.Feature[],
    });
    setFiresHere(firesOn ? firesInView(shown, boundsOf(m)) : null);
  };
  const drawFiresRef = useRef(drawFires);
  drawFiresRef.current = drawFires;

  // CAMP-112: попередження. Той самий маршрут, що й на сторінці
  // кемпінга, і той самий бюджет — клаузула 5.6 дає знімку десять
  // хвилин, тож перепитуємо, а не беремо раз.
  //
  // 🔴 КОЖЕН ВИХІД СТАВИТЬ СТАН, ЯКИЙ ЩОСЬ КАЖЕ. Мережа впала, 503 від
  // маршруту, тіло не тієї форми — усе лягає на `failed`, і панель під
  // мапою каже «немає свіжих даних». Порожня мапа без пояснення
  // читається як «усе спокійно», і це найгірша брехня саме тут.
  const [feed, setFeed] = useState<WarningFeed | null>(null);
  const [feedFailed, setFeedFailed] = useState(false);
  const [feedTick, setFeedTick] = useState(0);

  useEffect(() => {
    if (!hazardsOn) return;
    let cancelled = false;
    void fetch(WARNINGS_URL)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((body: unknown) => {
        if (cancelled) return;
        setFeed(body as WarningFeed);
        setFeedFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFeedFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [hazardsOn, feedTick]);

  // 🔴 Без цього вкладка переростає бюджет ліцензії й не знає про це —
  // та сама пастка, що на сторінці кемпінга. Період менший за десять
  // хвилин і збігається з `max-age` маршруту.
  useEffect(() => {
    if (!hazardsOn) return;
    const id = setInterval(() => setFeedTick((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, [hazardsOn]);

  // CAMP-112: які саме крапки обвести. 🔴 Рахується над тим, що ВЖЕ
  // завантажено, бо іншого ми й не малюємо: `querySourceFeatures`
  // віддає фічі, які MapLibre тримає для поточного вигляду.
  //
  // 🔴 Кільце зʼявляється лише там, де крапки окремі. На масштабі
  // всієї Європи мапа показує кластери й кружки регіонів, і підсвітити
  // кластер означало б сказати «тут попередження» про сотню кемпінгів,
  // із яких воно стосується трьох.
  const [hazardCount, setHazardCount] = useState(0);
  // 🔴 Попередження, які стосуються ВИДИМИХ кемпінгів, а не всі 183.
  // Клаузула 5.2 проти 5.3: кого називати — службу чи агрегатора —
  // вирішує те, що на екрані, а не те, що у фіді.
  const [hazardWarnings, setHazardWarnings] = useState<readonly Warning[]>([]);
  const paintHazards = useCallback(() => {
    const m = map.current;
    if (!m || !m.getLayer(HAZARD_HALO)) return;
    if (!hazardsOn || feed === null) {
      m.setFilter(HAZARD_HALO, ["in", ["get", "slug"], ["literal", []]]);
      setHazardCount(0);
      setHazardWarnings([]);
      return;
    }
    const now = new Date();
    const byZone = levelByZone(feed, now);
    const hit: string[] = [];
    const zonesHit = new Set<string>();
    for (const f of m.querySourceFeatures(SOURCE_ID)) {
      const p = (f.properties ?? {}) as Record<string, unknown>;
      const slug = typeof p.slug === "string" ? p.slug : null;
      if (slug === null) continue;
      const z = typeof p.z === "string" ? p.z : null;
      if (levelForSpot(z, byZone) === 0) continue;
      hit.push(slug);
      for (const code of String(z ?? "").split("|")) {
        const key = code.trim().toLowerCase();
        if (key !== "" && byZone.has(key)) zonesHit.add(key);
      }
    }
    // 🔴 Назвати треба саме ті служби, чиї попередження на екрані.
    // Перелічити всі 183 означало б приписати хорватське попередження
    // норвезькому краєвиду; клаузула 5.3 про конкретну службу.
    setHazardWarnings(
      splitByForce(feed.warnings ?? [], now).inForce.filter((w) =>
        (w.areas ?? []).some((a) =>
          (a.codes ?? []).some(
            (c) => typeof c === "string" && zonesHit.has(c.trim().toLowerCase()),
          ),
        ),
      ),
    );
    // 🔴 Унікальні: одна крапка може приїхати з кількох тайлів джерела,
    // і дубль у літералі нічого не ламає, але робить число під мапою
    // неправдивим.
    const unique = [...new Set(hit)];
    m.setFilter(HAZARD_HALO, ["in", ["get", "slug"], ["literal", unique]]);
    setHazardCount(unique.length);
  }, [feed, hazardsOn]);

  useEffect(() => {
    paintHazards();
    const m = map.current;
    if (!m) return;
    // Нові тайли приїжджають на рух — перерахувати треба тоді ж.
    m.on("idle", paintHazards);
    return () => {
      m.off("idle", paintHazards);
    };
  }, [paintHazards]);

  // The perimeters, once. 🔴 Every outcome sets a state that SAYS
  // something: a network failure, a 404 from a bad deploy and a file that
  // is not the shape we wrote all land on `missing`, which renders "no
  // fresh data" rather than an empty map with no explanation.
  useEffect(() => {
    let cancelled = false;
    void fetch(WILDFIRE_URL)
      .then((r) =>
        r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)),
      )
      .then((body: unknown) => {
        if (cancelled) return;
        const state = wildfireState(body, new Date());
        // 🔴 WHAT ARRIVED, not what we are allowed to draw. These were the
        // same line — `state.kind === 'fresh' ? state.fires : []` — and
        // the mutation run showed what that cost: with the freshness test
        // ALSO here, deleting the one in `drawFires` changed nothing,
        // because a stale feed had already been emptied on the way in. So
        // the test that claims "a stale feed draws nothing" was passing
        // over a deleted guard. One decision, in one place: this holds the
        // perimeters, `drawFires` decides whether they go on the map.
        const feed = readFeed(body);
        fires.current = feed ? feed.features : [];
        // 🔴 Straight from the feed that survived validation. The guard
        // that used to stand here — `state.kind !== 'loading'` — could
        // never be false: `wildfireState` returns `loading` for nothing at
        // all, and a line that cannot fail misleads about what guards what.
        attributionRef.current = feed ? feed.meta.attribution : "";
        setFireState(state);
      })
      .catch(() => {
        if (!cancelled) {
          fires.current = [];
          setFireState({ kind: "missing" });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Whatever changed — the data arriving, the reader switching the layer
  // off — the canvas and the sentence are rebuilt together.
  useEffect(() => {
    drawFiresRef.current();
  }, [fireState, firesOn]);

  /**
   * CAMP-200: put the drought picture on the map, or take it off.
   *
   * 🔴 ONE DECISION, IN ONE PLACE: `shown`. The picture is built only from
   * a state that is `current`, so a period past its budget draws nothing —
   * `droughtState` decides that, and nothing on the way in has already
   * emptied the state for it.
   *
   * 🔴 `data-drought-drawn` says whether a picture is on the map right now,
   * for the same reason `data-in-view` exists: the drawing lives in a WebGL
   * canvas that nothing else about the page can read.
   */
  const drawDrought = () => {
    const m = map.current;
    const el = container.current;
    const shown = droughtOn && droughtStateNow.kind === "current";
    droughtShown.current = shown;
    if (shown && !droughtImage.current && droughtStateNow.kind === "current") {
      // 🔴 CAMP-530: built off the main thread, so this returns at once and
      // `drawDrought` runs again when the picture arrives. `droughtBuilding`
      // keeps a second call (a re-render) from starting a second worker.
      if (!droughtBuilding.current) {
        droughtBuilding.current = true;
        const abort = new AbortController();
        droughtAbort.current = abort;
        buildDroughtImageOffThread(droughtStateNow, abort.signal)
          .then(
            (r) => r,
            (e) => (e instanceof PaintAborted ? null : { image: null, painter: "main" as Painter }),
          )
          .then((r) => {
            droughtBuilding.current = false;
            // 🔴 Gone, or abandoned: nothing is drawn, nothing is said.
            if (!r && !mounted.current) return;
            if (!mounted.current || abort.signal.aborted) return;
            if (!r || !r.image) {
              // 🔴 A panel that describes a drawn layer over a map it could not
              // draw on is the blank that reads as an all-clear. `missing` is
              // the honest state for "we hold it and cannot show it".
              droughtShown.current = false;
              const e2 = container.current;
              if (e2) e2.dataset.droughtDrawn = "0";
              setDroughtStateNow({ kind: "missing" });
              return;
            }
            droughtImage.current = r.image;
            // 🔴 Which path painted it, for the test that must see the worker
            // work in a production build (and not the fallback quietly doing it).
            const e3 = container.current;
            if (e3) e3.dataset.droughtPainter = r.painter;
            setDroughtPictureReady(true);
            drawDroughtRef.current();
          });
      }
    }
    if (m) tryAttachDrought(m, droughtImage.current, shown);
    if (el) {
      el.dataset.droughtDrawn = droughtIsDrawn(m) ? "1" : "0";
      el.dataset.droughtUnderLabels = droughtUnderLabels(m);
    }
  };
  const drawDroughtRef = useRef(drawDrought);
  drawDroughtRef.current = drawDrought;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // 🔴 CAMP-530: the page is gone — terminate the worker, build nothing.
      droughtAbort.current?.abort();
    };
  }, []);

  // 🔴 THE FILE IS ASKED FOR ONLY WHEN THE LAYER IS FIRST SWITCHED ON, and
  // that is the whole point of it being off by default: a reader who never
  // looks at drought pays nothing for it — no request, not a fast one.
  // Switching it off and on again does not ask twice.
  //
  // 🔴 Every outcome sets a state that SAYS something — a network failure,
  // a 404 from a bad deploy and a payload that is not the shape we wrote
  // all land on `missing`, which renders "no drought reading" and never a
  // blank.
  useEffect(() => {
    if (!droughtOn || droughtAsked.current) return;
    droughtAsked.current = true;
    void fetch(DROUGHT_URL)
      .then((r) =>
        r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)),
      )
      .then((body: unknown) => readDroughtPayload(body, new Date()))
      .then((state) => {
        if (mounted.current) setDroughtStateNow(state);
      })
      .catch(() => {
        if (mounted.current) setDroughtStateNow({ kind: "missing" });
      });
  }, [droughtOn]);

  useEffect(() => {
    drawDroughtRef.current();
  }, [droughtStateNow, droughtOn]);

  // 🔴 Read through a ref inside the fetch above: that effect runs once,
  // and closing over `filters` would pin it to whatever was set on the
  // first render — so a link opened with filters already in its query
  // string would load, then quietly draw everything.
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  const applyFilterState = (state: MapFilterState) => {
    const all = everything.current;
    const { shown, unknownExcluded } = applyFilters(all, state);
    drawn.current = shown;

    // 🔴 The map is fed EVERYTHING that matches, not only what is on
    // screen. Chunks are kept, so a pan inside the loaded area must not
    // wait for a re-filter to put markers back.
    if (map.current) setCampsiteFeatures(map.current, shown);

    // 🔴 CAMP-133: what the panel says is about the VISIBLE AREA.
    //
    // `total` used to be `all.length` — every campsite fetched so far.
    // Chunks are deliberately never discarded, so that denominator only
    // ever grew, and it grew with where the reader had been rather than
    // with what was on screen. It answered no question a reader has.
    //
    // The visible area is a set they can see. It is also complete —
    // every chunk overlapping the view is in hand by the time the state
    // is `ready` — which is the argument `withinView` spells out.
    const m = map.current;
    const inView = m ? withinView(all, boundsOf(m)) : [];
    const here = applyFilters(inView, state);
    setTally({
      shown: shown.length,
      total: all.length,
      unknownExcluded,
      inViewShown: here.shown.length,
      inViewTotal: inView.length,
      inViewUnknownExcluded: here.unknownExcluded,
      inViewOvernight: overnightTally(inView, state),
    });

    // 🔴 Republish `data-in-view` NOW, not at the map's next idle.
    //
    // It is derived from `drawn.current`, which this function has just
    // replaced — so leaving it to `idle` publishes a number about the
    // filter the reader had before they clicked.
    //
    // Measured, and it is why this line exists: with the panel reading
    // the idle-published attribute, ticking "also show where this is
    // not recorded" left `data-in-view` at 27 where the panel said 45,
    // and the spec failed on webkit-desktop, mobile-safari, tablet and
    // mobile-chrome while passing on chromium. A number published on an
    // event that may not come is the CAMP-134 shape again.
    //
    // The cluster counts alongside it are queried from what is
    // RENDERED, and clustering happens in a worker, so those stay
    // behind until the map idles and republishes. That is why the specs
    // that read them poll.
    publishRef.current?.();
  };

  useEffect(() => {
    applyFilterState(filters);

    // 🔴 history.replaceState, not the Next router. A filtered map should
    // be a link somebody can send, but routing would re-render the page
    // and tear down the map on every tick of a checkbox — the reader
    // would lose their position mid-filter.
    const qs = toSearchParams(filters);
    const url = qs
      ? `${window.location.pathname}?${qs}`
      : window.location.pathname;
    window.history.replaceState(null, "", url);
  }, [filters]);

  // 🔴 CAMP-169: `still` is written AFTER the commit that follows the stop.
  //
  // Not at `moveend`, not at `idle`. Both fire before the numbers for the
  // resting view have reached the DOM: `moveend` starts `refresh`, whose
  // tally is a React state and lands in a later task, and `idle` can fire
  // in the very frame that ends the ease — ahead of that tally. A `still`
  // written there would tell a spec the map had settled while
  // `data-in-view-total` and `data-map-state` still described the view it
  // had just left, which is the defect this attribute exists to prevent.
  //
  // Every stop is followed by a commit of one of these two states: the
  // wide branch of `refresh` sets `dataState`, the detail branch sets
  // `tally` (and `dataState` when chunks are missing). So this runs after
  // every stop, and it runs after the DOM carries what `refresh` decided.
  //
  // `isMoving()` because a commit can land mid-ease — a filter ticked
  // during the zoom re-tallies — and that commit must not claim rest. A
  // spec that ticks a filter while the map is still easing is the case
  // this was written against.
  useEffect(() => {
    const m = map.current;
    const el = container.current;
    if (m && el && !m.isMoving()) el.dataset.camera = "still";
  }, [tally, dataState]);

  // Switching sources.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const target = MAP_SOURCES.find((s) => s.id === sourceId);
    if (!target) return;
    // The map is constructed with the first style, and this effect also
    // runs on mount — without the guard every page load fetched that
    // same style document a second time and re-diffed it.
    if (applied.current === target.style) return;
    applied.current = target.style;
    m.setStyle(target.style);
  }, [sourceId]);

  // CAMP-221 — the satellite layer, added over the basemap and under
  // everything we draw.
  //
  // 🔴 A RASTER LAYER, NOT A STYLE SWAP. `setStyle` discards every source
  // and layer we added — this file says so in four places — so swapping
  // the whole style for orthophotos would drop the campsites, the
  // clusters and the fire polygons and make them all reload. The photo
  // goes underneath instead, and nothing else moves.
  //
  // 🔴 ATTRIBUTION IS THE SOURCE'S OWN FIELD. MapLibre renders
  // `attribution` from the raster source in the control it already
  // shows, so the string cannot be forgotten by a later edit to the
  // markup: remove the layer and the credit goes with it, keep the layer
  // and the credit is there. The strings are read verbatim from each
  // service — see `satellite-sources.json`.
  const appliedSatellite = useRef<string | null>(null);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const source = satelliteOn ? satelliteFor(countriesInView) : null;

    const drop = () => {
      if (m.getLayer(SATELLITE_LAYER)) m.removeLayer(SATELLITE_LAYER);
      if (m.getSource(SATELLITE_SOURCE)) m.removeSource(SATELLITE_SOURCE);
      appliedSatellite.current = null;
    };

    if (!source) {
      drop();
      return;
    }

    // 🔴 NOT GATED ON `isStyleLoaded()`, and this file already knew why.
    // The comment above `whenDrawable` records it: that predicate reports
    // false FOR EVER on a map whose GeoJSON source is being updated —
    // which is what the campsite layer does on every pan. I used it as a
    // gate anyway and measured the result: the effect ran with the right
    // source, `styleLoaded` was false, and the network made zero requests
    // to the tile service. A condition standing in for an operation
    // drifts from it; this performs the operation and reads the answer.
    const apply = () => {
      // 🔴 WHOSE SOURCE, NOT WHETHER A SOURCE. This read
      // `if (m.getSource(SATELLITE_SOURCE)) return true;` — the id is the
      // same string for every country, so once Spain's tiles were on the
      // map, panning into France found "a source" and left them there.
      // Measured on the live services 11.10.2026: the Spanish WMTS
      // answers a French tile with HTTP 200 and 1561 bytes of flat fill,
      // so the reader saw that fill under the credit "© IGN España".
      // `drop()` could not save it either: it only ran when there was no
      // source to offer at all.
      if (m.getSource(SATELLITE_SOURCE)) {
        if (appliedSatellite.current === source.id) return true;
        drop();
      }
      try {
        m.addSource(SATELLITE_SOURCE, rasterSourceSpec(source));
        // Under our own first layer, so markers and circles stay on top.
        const below = m.getLayer(REGION_CIRCLE) ? REGION_CIRCLE : undefined;
        m.addLayer(
          { id: SATELLITE_LAYER, type: "raster", source: SATELLITE_SOURCE },
          below,
        );
        appliedSatellite.current = source.id;
        return true;
      } catch (err) {
        // Only "the style is still loading" is worth another go. Anything
        // else is a real failure and retrying would hide it.
        const message = (err as Error)?.message ?? String(err);
        if (/not done loading|style is not done/i.test(message)) {
          drop();
          return false;
        }
        throw err;
      }
    };

    // 🔴 IT WAITS INSTEAD OF GIVING UP, and the first version did not —
    // it read `if (!m.isStyleLoaded()) return;` and nothing woke it, so
    // on a map whose style was still loading the layer was never added.
    // Measured: the button turned on, `aria-pressed` went true, and the
    // network made **zero** requests to the tile service.
    //
    // That is the same shape as the lost wake-up in CAMP-175, written by
    // me hours after fixing it there. `retryOnEvent` is the mechanism
    // that card left behind, already tested, so this uses it rather than
    // inventing a second one.
    if (apply()) return;
    const stop = retryOnEvent(m, () => {
      if (apply()) stop();
    });
    return stop;
  }, [satelliteOn, countriesInView, sourceId]);

  // 🔴 The fallback the card asks for. A style that 404s or times out
  // leaves MapLibre showing an empty grey rectangle with no explanation,
  // which reads as "the site is broken" rather than "one supplier is
  // down". Moving to the next source keeps the map usable and the notice
  // says which one failed.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const current = MAP_SOURCES.find((s) => s.id === sourceId);
    if (!current) return;

    const onError = (ev: { error?: unknown }) => {
      // MapLibre types the payload as a plain ErrorEvent; a network
      // failure carries an AJAXError with the failing url on it.
      // Narrowed rather than cast, so a shape change surfaces as a miss
      // instead of a crash.
      const err = ev.error as { url?: string } | undefined;

      // 🔴 Match on the URL, not on the status code. Individual tiles
      // 404 at the edge of coverage constantly — three did in one
      // ordinary session — and a map that changed supplier on every
      // missing tile would flicker between providers while the reader
      // pans. Only the style document failing means this supplier is
      // actually unusable.
      if (!err?.url?.startsWith(current.style)) return;

      // Each source is tried once. Without this the list wraps and a
      // genuine outage — every supplier down, or the reader offline —
      // becomes an infinite switching loop instead of one clear message.
      tried.current.add(current.id);
      const next = MAP_SOURCES.find((s) => !tried.current.has(s.id));
      setFailed(next ? current.provider : "all");
      if (next) setSourceId(next.id);
    };

    m.on("error", onError);
    return () => {
      m.off("error", onError);
    };
  }, [sourceId]);

  if (unsupported) {
    // No switcher, no empty frame — those would only invite clicking on
    // something that cannot work. One sentence, and the reader's
    // attention goes to the country list below, which is on this page
    // already and needs nothing but HTML.
    return (
      <p
        role="status"
        data-testid="map-unsupported"
        className="max-lg:order-2 lg:col-span-2 rounded-card border border-line-2 bg-surface p-4 text-sm text-ink-2"
      >
        This browser cannot display the interactive map — it needs WebGL, which
        is switched off or unavailable here. Every campsite is still reachable
        from the country list below.
      </p>
    );
  }

  return (
    <>
      {/* 🔴 CAMP-454. ДВІ КОЛОНКИ: зліва налаштування, справа мапа на всю
          висоту. Компонент віддає ФРАГМЕНТ із трьох клітинок сітки сторінки
          (`app/map/page.tsx` тримає сітку й заголовок у серверному HTML, бо
          мапа без JS не рендериться): смуга з лічильником, панель
          налаштувань і сцена.

          🔴 ЛІЧИЛЬНИК І ПОВІДОМЛЕННЯ ПРО СТАН — ПОЗА ШУХЛЯДОЮ, на будь-якій
          ширині. «N campsites in view» (CAMP-297) і «дані не завантажились»
          (CAMP-127) — відповідь мапи, а не налаштування: сховані за
          кнопкою, вони б мовчали саме тоді, коли треба сказати. */}
      <div
        data-testid="map-bar"
        className="max-lg:order-2 lg:col-start-1 lg:row-start-2"
      >
        {/* 🔴 The in-view numbers, not the fetched ones. CAMP-133: the
            denominator a reader is given has to be a set they can see. */}
        {/* 🔴 CAMP-297: лічильник НАД панеллю. Усередині неї він лежав
            на 756 px і на телефоні 844 px був на самій межі екрана, а
            на коротшому — за нею. */}
        <MapCount
          shown={tally.inViewShown}
          total={tally.inViewTotal}
          dataState={dataState}
          state={filters}
          overnight={tally.inViewOvernight}
        />

        <ZeroResultBeacon
          ready={dataState.kind === "ready"}
          shown={tally.inViewShown}
          total={tally.inViewTotal}
          state={filters}
        />

        
        <button
          type="button"
          data-testid="map-settings-toggle"
          aria-expanded={settingsOpen}
          aria-controls="map-settings"
          onClick={() => setSettingsOpen((o) => !o)}
          className="mt-3 inline-flex min-h-12 items-center rounded-card border border-line-2 bg-surface px-4 text-sm font-semibold text-heading lg:hidden"
        >
          {settingsOpen ? "Close settings" : "Layers and filters"}
        </button>
      {/* 🔴 CAMP-127: what the map is doing, in words, above the canvas.
          
          The defect this replaces: the data request answered 500, the
          catch swallowed it, and the panel read "0 campsites" over an
          empty map. A reader reads that as "there are none here". Now
          loading says loading, a failure says what failed, and a view
          too wide for markers says what the circles are. A working map
          says nothing at all — silence is reserved for the one case
          where it is true. */}
      {dataMessage(dataState) && (
        <p
          role="status"
          data-testid="map-data-state"
          data-kind={dataState.kind}
          className={
            "mt-3 rounded border p-3 text-sm " +
            (dataState.kind === "failed"
              ? "border-warn/40 bg-warn/5 text-ink-2"
              : "border-line-2 bg-surface text-ink-2")
          }
        >
          {dataMessage(dataState)}
        </p>
      )}
      {failed && (
        <p
          role="status"
          data-testid="map-fallback"
          className="mt-3 rounded border border-warn/40 bg-warn/5 p-3 text-sm text-ink-2"
        >
          {failed === "all" ? (
            <>
              The map could not be loaded from any of our sources. Every
              campsite is still reachable from the country list below.
            </>
          ) : (
            <>
              {failed} did not respond, so the map switched to {active.label}.
            </>
          )}
        </p>
      )}
      </div>

      {/* Налаштування. Від lg колонка зліва; прокручується разом зі сторінкою,
          а мапа ЛИПНЕ праворуч на висоту вікна (не вкладений скрол: у
          ньому нижні елементи опинялись під банером cookie без змоги
          прокрутити їх вище — Playwright і читач б'ються в той самий банер); нижче
          шухляда, закрита, доки читач не попросить: розкривається ПІД
          кнопкою й НАД мапою, у потоці сторінки.

          🔴 У ПОТОЦІ, А НЕ ПОВЕРХ МАПИ. Перша версія була листом знизу
          (`fixed`), і вона накривала нижні 42% полотна: 18 із 103 тестів
          мапи на телефоні впали саме тому, що палець (і Playwright) бив у
          лист, а не в мапу — клік по кластеру, перетягування, знімок
          полотна. Читач у тієї ж біди: відкрив фільтри й не бачить, що
          вони зробили з мапою під листом. У потоці лічильник «N campsites
          in view» над панеллю лишається на екрані, а мапа не перекрита.

          Закрита, вона `hidden`, а не лише зсунута: інакше клавіатура ходила
          б по елементах, яких не видно. */}
      <aside
        id="map-settings"
        data-testid="map-settings"
        aria-label="Map settings"
        data-open={settingsOpen ? "yes" : "no"}
        className={
          (settingsOpen ? "" : "max-lg:hidden ") +
          "max-lg:order-2 max-lg:max-h-[60dvh] max-lg:overflow-y-auto max-lg:rounded-card max-lg:border max-lg:border-line-2 max-lg:bg-surface max-lg:p-4 " +
          "lg:col-start-1 lg:row-start-3"
        }
      >
        <MapSection title="Layers">
      {/* CAMP-122's registry, finally load-bearing: only layers marked
          live are offered, so a switch is never a promise.

          🔴 And the campsites are deliberately NOT given a switch here.
          Un-drawing them is not one line: the chunk pipeline, the "N
          campsites in view" panel and the wide-view region circles all
          describe that dataset, and a switch that greyed the button while
          61 557 markers stayed on the map would be precisely the promise
          this registry exists to prevent. The filters panel below already
          empties the campsites through its TYPE "None" control. Giving
          them a real switch means a new data state in map-chunks.ts and a
          sentence for it, which is CAMP-122's work and not this card's to
          do badly. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-3">
        <div
          role="group"
          aria-label="Layers"
          className="flex flex-wrap gap-x-1.5 gap-y-3"
        >
          {LAYERS.filter(
            (l) => l.status === "live" && l.id !== "campsites",
          ).map((l) => (
            <LayerChip
              key={l.id}
              layer={l}
              on={layers.includes(l.id as LayerId)}
              onToggle={() => setLayers((now) => toggleLayer(now, l.id))}
            />
          ))}
        </div>
      </div>

        </MapSection>
        <MapSection title="Map style">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-3">
        <div
          role="group"
          aria-label="Map style"
          className="flex flex-wrap gap-x-1.5 gap-y-3"
        >
          {MAP_SOURCES.map((s: MapSource) => (
            <Button
              key={s.id}
              type="button"
              onClick={() => setSourceId(s.id)}
              aria-pressed={s.id === sourceId}
              data-source={s.id} variant={s.id === sourceId ? 'accent' : 'chip'} size="sm">
              {s.label}
            </Button>
          ))}

          {/* CAMP-221 — Satellite, beside the cartographic styles because
              that is what the mockup's three are: Map · Satellite ·
              Terrain, one switcher.

              🔴 DISABLED WITH A REASON, never a grey rectangle. Coverage
              is national — Esri, Bing and Google are closed to us by
              licence — so outside Spain and France there is no imagery
              to show, and an empty photo layer reads as "no campsites
              here" rather than "no photographs here". */}
          {/* 🔴 `aria-disabled`, NOT `disabled`. A disabled button leaves
              the tab order, so a reader using a keyboard never finds out
              the control exists — and the `title` that explains why it is
              off is unreachable without a pointer. This stays focusable,
              does nothing when pressed, and points at the sentence below
              with `aria-describedby`, so the reason is read out with the
              button rather than hidden behind a hover. */}
          <Button
            type="button"
            onClick={() => {
              if (satelliteSource) setSatelliteOn((on) => !on);
            }}
            aria-pressed={satelliteOn && satelliteSource !== null}
            aria-disabled={satelliteSource === null}
            aria-describedby={
              satelliteSource === null ? SATELLITE_WHY_ID : undefined
            }
            data-source="satellite" variant={satelliteOn && satelliteSource !== null ? 'accent' : 'chip'} size="sm">
            Satellite
          </Button>
        </div>
        {satelliteSource === null && (
          <p id={SATELLITE_WHY_ID} className="w-full text-xs text-ink-2">
            {whySatelliteUnavailable(countriesInView)}
          </p>
        )}
      </div>

        </MapSection>
        <MapSection title="Campsites">
<MapFilters
          state={filters}
          onChange={setFilters}
          unknownExcluded={tally.inViewUnknownExcluded}
        />
      
      {/* 🔴 CAMP-222. Colour is never the only channel (WCAG 1.4.1).
          Five fills nobody can decode are decoration; this is what turns
          them into information, and it works for a reader who cannot
          tell any of them apart.

          Below the map, not floating over it — the same reason the
          filters are a sibling and not an overlay (CAMP-35 / UST-466):
          a panel over the canvas has to shrink or hide on a phone, and
          a legend that hides is a legend that is not there.

          🔴 It lists TYPE_COLOUR and deliberately not UNKNOWN_COLOUR.
          Review asked why the grey is undecoded: because it is drawn
          only for a kind we have no colour for, and all five kinds OSM
          gives us are mapped — so a swatch for it would explain
          something the map cannot currently show. A new kind added to
          TYPE_COLOUR appears here on its own; a kind that reaches the
          grey is a signal to map it, not to caption it. */}
      <ul
        data-testid="map-legend"
        aria-label="What the marker colours mean"
        className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-ink-2"
      >
        {Object.entries(TYPE_COLOUR).map(([kind, colour]) => (
          <li key={kind} className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-3 w-3 shrink-0 rounded-full border-2"
              style={{ backgroundColor: colour, borderColor: MARKER_STROKE }}
            />
            {TYPE_LABEL[kind] ?? kind}
          </li>
        ))}
      </ul>
        </MapSection>
        <MapSection title="Layer notes">
      {/* CAMP-153, CAMP-162. The fire layer always says something — see
          the component for why, and why it is a component: the words
          beside Copernicus data are a licence matter, and a check can
          only read them if the panel can be rendered on its own. */}
      <WildfirePanel state={fireState} on={firesOn} inView={firesHere} compact />
      {/* CAMP-200, CAMP-162. The drought layer's own note: the period, the
          key to the colours and the credit beside the data. Mounted only
          while the layer is on — see the component for why. */}
      {droughtOn && (
        <DroughtLayerPanel state={droughtStateNow} pictureReady={droughtPictureReady} compact />
      )}
      {/* CAMP-112. 🔴 ТА САМА ПАНЕЛЬ, ЩО НА СТОРІНЦІ КЕМПІНГА, і це не
          економія: вона вже несе всі сім умов клаузули 5 — службу,
          час випуску, посилання, дисклеймер дослівно — і кожну з них
          тримає окремий тест (CAMP-152). Друга панель поруч означала б
          другий набір умов, який розійдеться з першим мовчки.

          🔴 Рівень каже вона ж, словами служби. На мапі його немає,
          бо три теплі кольори в палітру не вмістились, і це
          виявилось на краще: власна триколірна шкала читалась би як
          НАША оцінка тяжкості. */}
      {hazardsOn && (() => {
        const state = warningState(
          feedFailed ? null : feed,
          hazardWarnings,
          new Date(),
        );
        // 🔴 Правило живе в `map-hazard.ts` і має там свої випадки:
        // рядок про число стверджує ВІДСУТНІСТЬ, тож мовчить, коли
        // стверджувати нема чого. Знайдено на знімку візуального тесту.
        const canCount = canCountSpots(state);
        return (
          <>
            {canCount && (
              <p className="mt-3 text-sm text-ink-2" data-testid="hazard-count">
                {hazardCount === 0
                  ? "No campsite in view is covered by a warning in force."
                  : hazardCount === 1
                    ? "1 campsite in view is covered by a warning in force."
                    : `${hazardCount} campsites in view are covered by a warning in force.`}
              </p>
            )}
            <WarningPanel state={state} compact />
          </>
        );
      })()}
        </MapSection>
      </aside>

      <div
        ref={stage}
        data-testid="map-stage"
        className="relative flex flex-col max-lg:order-3 lg:sticky lg:top-24 lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:h-[calc(100dvh-7rem)] lg:min-h-[560px] group-data-[fullscreen=true]/map:lg:top-4 group-data-[fullscreen=true]/map:lg:h-[calc(100dvh-2rem)]"
      >
        <div className="relative min-h-[420px] flex-1 max-lg:h-[calc(100dvh-9rem)] max-lg:flex-none">
      <div
        ref={container}
        data-testid="map"
        // 🔴 What the map is doing, so a test can wait for a state to
        // BE rather than for a message to be absent.
        //
        // The spec comparing the map against the API read the counts the
        // moment any marker arrived, while the remaining chunks for the
        // viewport were still in flight \u2014 and compared a half-loaded map
        // with a complete API answer. Waiting on the absence of the
        // status line would have the same hole the search had: absent is
        // also true before React has rendered anything.
        data-map-state={dataState.kind}
        // 🔴 CAMP-169: `data-camera` ('moving' | 'still') lives on this
        // element too, but it is written by the map's own events and not
        // from here — see the `movestart` handler and the effect on
        // [tally, dataState]. `ready` says nothing is being fetched; only
        // `still` says the camera has stopped AND that what `refresh`
        // publishes for the view it stopped on is in the DOM: the drawn
        // numbers (`data-bounds`, `data-in-view`) in both of its branches,
        // and the tally in the detail one. The wide branch has no tally to
        // give — the panel says "zoom in" there — so `data-in-view-total`
        // and `data-shown` keep whatever the last detail view left.
        data-active-source={active.id}
        // 🔴 Two scopes, and each says which it is.
        //
        // `shown` / `total` / `unknown-excluded` are over everything
        // FETCHED — the map's bookkeeping, and the barrier a spec uses
        // for "a chunk has arrived".
        //
        // `in-view-*` are over the visible area: they are the numbers
        // the panel prints, so a spec can check the sentence against
        // them instead of against a set the reader cannot see.
        // `data-in-view` itself is written by `publishDrawn`, from the
        // same `withinView` rule, whenever the drawn set changes.
        data-shown={tally.shown}
        data-total={tally.total}
        data-unknown-excluded={tally.unknownExcluded}
        data-in-view-total={tally.inViewTotal}
        data-in-view-unknown-excluded={tally.inViewUnknownExcluded}
        className="h-full min-h-[420px] w-full overflow-hidden rounded-card border border-line-2"
      />
          <button
            type="button"
            data-testid="map-fullscreen"
            aria-pressed={fullscreen}
            onClick={toggleFullscreen}
            className="absolute right-2.5 top-[120px] z-10 inline-flex min-h-12 items-center rounded-card border border-line-2 bg-surface px-4 text-sm font-semibold text-heading shadow"
          >
            {fullscreen ? "Exit full screen" : "Full screen"}
          </button>
        </div>
      {/* 🔴 THE SATELLITE CREDIT HAS TO LIVE HERE TOO, not only in
          MapLibre's own control. That control is built with
          `compact: true`, and `_updateCompactMinimize` strips
          `maplibregl-compact-show` on the map's `drag` event — so the
          credit is behind an ⓘ the moment a reader pans, which is the
          first thing anybody does. For CC BY and for the Licence Ouverte
          the credit is a condition, not a courtesy, and a condition met
          only until someone touches the map is not met.

          Printed from the source record, never written here: see
          `rasterSourceSpec` and the guard that refuses a credit the
          component composes itself. */}
      <p className="mt-2 text-xs text-ink-2" data-testid="map-attribution">
        {active.attribution}
        {satelliteOn && satelliteSource
          ? ` · ${satelliteSource.attribution}`
          : ""}
      </p>
      </div>
    </>
  );
}

/** Titled group in the settings column. */
function MapSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mb-5 border-b border-line-2 pb-5 last:border-b-0">
      <h2 className="mb-3 text-xs uppercase tracking-[0.1em] text-ink-2">
        {title}
      </h2>
      {children}
    </section>
  );
}

/**
 * The card shown when a campsite marker is clicked.
 *
 * 🔴 What it does NOT show is the deliberate part. The design asks for a
 * rating, a photo and a price; we hold none of the three — there are no
 * reviews yet, no photo submissions, and OpenStreetMap records whether a
 * site charges, never how much. Empty stars and a grey placeholder frame
 * would make the map look complete and every campsite look unrated. The
 * card shows what we know and is quiet about the rest, which is the same
 * rule as the three-state amenities: an absence is never rendered as a
 * negative.
 */
function markerCard(p: SpotProperties): HTMLElement {
  const root = document.createElement("div");
  root.className = "ct-popup";

  const title = document.createElement(p.href ? "a" : "strong");
  title.textContent = p.name || "Unnamed campsite";
  title.className = "ct-popup-title";
  if (p.href && title instanceof HTMLAnchorElement) title.href = p.href;
  root.append(title);

  const kind = TYPE_LABEL[p.type];
  if (kind) {
    const el = document.createElement("p");
    el.className = "ct-popup-kind";
    el.textContent = kind;
    root.append(el);
  }

  const yes = AMENITY_KEYS.filter((key) => p[key] === "yes");
  const no = AMENITY_KEYS.filter((key) => p[key] === "no");

  if (yes.length || no.length) {
    const list = document.createElement("ul");
    list.className = "ct-popup-amenities";
    for (const key of yes) {
      const li = document.createElement("li");
      li.textContent = AMENITY_LABEL[key];
      list.append(li);
    }
    for (const key of no) {
      const li = document.createElement("li");
      li.className = "is-no";
      li.textContent = `No ${AMENITY_LABEL[key].toLowerCase()}`;
      list.append(li);
    }
    root.append(list);
  } else {
    // Every amenity unknown. Saying so is the honest state, and it is
    // also true of a large share of OSM campsites.
    const el = document.createElement("p");
    el.className = "ct-popup-empty";
    el.textContent = "Facilities are not recorded for this site yet.";
    root.append(el);
  }

  if (p.href) {
    const more = document.createElement("a");
    more.href = p.href;
    more.className = "ct-popup-link";
    more.textContent = "Open campsite page";
    root.append(more);
  }

  return root;
}
