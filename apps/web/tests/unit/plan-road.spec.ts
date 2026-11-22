import { expect, test } from "@playwright/test";
import { planRoad, vehicleForRouting } from "../../src/lib/plan-road";
import { ROAD_FALLBACK_REASON } from "../../src/lib/route-geometry";
import type { TripStop } from "../../src/lib/plan";

// CAMP-457 step 2 — the planner's vehicle reaches the Valhalla costing.
// No network: `fetch` is a stub, matched by hostname.

const STOPS: TripStop[] = [
  { label: "Zagreb", point: { lat: 45.815, lon: 15.9819 } },
  { label: "Split", point: { lat: 43.5081, lon: 16.4402 } },
];
const ON = { ROUTING_PROVIDER: "valhalla", VALHALLA_URL: "http://valhalla.test:8002" };

// Hand-written Valhalla answer: one leg Zagreb→Split, polyline6 from the sibling spec.
const answer = () => ({
  trip: {
    legs: [
      {
        shape: "olikvAwsmn]ndpd@g|r^vngfBnxsB",
        summary: { length: 410, time: 15720, has_toll: true },
      },
    ],
  },
});

function stub(status = 200) {
  const calls: { url: string; body: { costing_options: { truck: unknown } } }[] = [];
  const fetchImpl = ((url: string, init: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init.body)) });
    return Promise.resolve(
      new Response(JSON.stringify(answer()), { status }),
    );
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

test("🔴 the reader's height, length and weight are in the Valhalla costing options", async () => {
  const { calls, fetchImpl } = stub();
  const r = await planRoad(
    STOPS,
    { heightM: 2.9, lengthM: 6.1, weightT: 3.0 },
    { env: ON, fetchImpl },
  );
  expect(r.available).toBe(true);
  expect(calls).toHaveLength(1);
  expect(new URL(calls[0].url).hostname).toBe("valhalla.test");
  expect(calls[0].body.costing_options.truck).toEqual({
    height: 2.9,
    width: 2.3,
    length: 6.1,
    weight: 3.0,
  });
});

test("🔴 a blank dimension is the reference camper's value, field by field, never 0", async () => {
  const { calls, fetchImpl } = stub();
  await planRoad(STOPS, { heightM: null, lengthM: 0, weightT: 2.5 }, { env: ON, fetchImpl });
  expect(calls[0].body.costing_options.truck).toEqual({
    height: 3.2,
    width: 2.3,
    length: 7.5,
    weight: 2.5,
  });
  expect(vehicleForRouting({ heightM: NaN, lengthM: -1, weightT: null })).toEqual({
    heightM: 3.2,
    widthM: 2.3,
    lengthM: 7.5,
    weightT: 3.5,
  });
});

test("flags off: no request is made and the answer is the unchanged honest nothing", async () => {
  for (const env of [{}, { ROUTING_PROVIDER: "valhalla" }, { VALHALLA_URL: ON.VALHALLA_URL }]) {
    const { calls, fetchImpl } = stub();
    const r = await planRoad(STOPS, { heightM: 2.9, lengthM: 6, weightT: 3 }, { env, fetchImpl });
    expect(calls).toHaveLength(0);
    expect(r).toEqual({
      available: false,
      reason:
        "Road distance is not shown: the only distance on this page is the straight line between the stops.",
    });
  }
});

test("Valhalla failing gives the existing fallback sentence, not a figure", async () => {
  const { fetchImpl } = stub(503);
  const r = await planRoad(STOPS, { heightM: 3, lengthM: 7, weightT: 3 }, { env: ON, fetchImpl });
  expect(r).toEqual({ available: false, reason: ROAD_FALLBACK_REASON });
});
