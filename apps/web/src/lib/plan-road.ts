// CAMP-457 step 2: the planner's side of road routing.
//
// 🔴 WHERE THE PLANNER'S ROUTE IS COMPUTED. Nowhere as a road. `POST /plan`
// (apps/api/src/plan) is STRAIGHT-LINE ONLY and refuses a vehicle field on
// purpose; the form's height/length/weight stay in the browser (`TripRequest.
// vehicle`) and never reached any router. This module is the seam that lets
// them reach one: the same provider and the same two flags as the route pages
// (`ROUTING_PROVIDER=valhalla` + `VALHALLA_URL`), off by default, so with the
// flags unset `planRoad` is the honest nothing and no request is made.
//
// 🔴 A blank or unreadable dimension is the REFERENCE CAMPER's value, field by
// field, never 0 and never Valhalla's lorry default. Width is not on the form.
//
// 🔴 A failing engine is `ROAD_FALLBACK_REASON`, not an invented figure.

import type { TripStop, VehicleValues } from './plan';
import {
  DEFAULT_WIDTH_M,
  REFERENCE_CAMPER,
  ROAD_FALLBACK_REASON,
  routeGeometryProvider,
  type RouteGeometryResult,
  type VehicleDims,
} from './route-geometry';

const usable = (n: number | null | undefined): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n > 0;

/** The reader's dimensions over the reference camper, per field. */
export function vehicleForRouting(
  v: Pick<VehicleValues, 'heightM' | 'lengthM' | 'weightT'>,
): VehicleDims {
  return {
    heightM: usable(v.heightM) ? v.heightM : REFERENCE_CAMPER.heightM,
    widthM: DEFAULT_WIDTH_M,
    lengthM: usable(v.lengthM) ? v.lengthM : REFERENCE_CAMPER.lengthM,
    weightT: usable(v.weightT) ? v.weightT : REFERENCE_CAMPER.weightT,
  };
}

/** The road through the trip's stops for the reader's vehicle, or why not. */
export async function planRoad(
  stops: TripStop[],
  vehicle: Pick<VehicleValues, 'heightM' | 'lengthM' | 'weightT'>,
  opts: { env?: Record<string, string | undefined>; fetchImpl?: typeof fetch } = {},
): Promise<RouteGeometryResult> {
  const provider = routeGeometryProvider({
    vehicle: vehicleForRouting(vehicle),
    env: opts.env,
    fetchImpl: opts.fetchImpl,
  });
  try {
    return await provider.road(stops.map((s) => ({ lat: s.point.lat, lon: s.point.lon })));
  } catch (e) {
    console.warn(`[road] ${provider.id} failed for the planner: ${(e as Error).name}`);
    return { available: false, reason: ROAD_FALLBACK_REASON };
  }
}
