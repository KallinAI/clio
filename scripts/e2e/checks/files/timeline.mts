// Writes made-up Timeline files, the way phones export them and the way Google did before: npx tsx timeline.mts <folder>
import { writeFileSync } from "node:fs";
import { madeUpTimeline, madeUpVisits, PLACES } from "../../../../apps/server/test/made-up-timeline.ts";
const [out] = process.argv.slice(2);
writeFileSync(`${out}/Timeline.json`, madeUpTimeline());
writeFileSync(`${out}/shopping.txt`, "milk, eggs\n");

// The way Google had it, a file for each month, in a zip file made by timeline-zip.py.
const e7 = (degrees: number) => Math.round(degrees * 1e7);
const NAMES: Record<string, [string, string]> = {
  flat: ["100 S Wacker Dr", "100 S Wacker Dr\nChicago, IL"],
  office: ["The Loop Building", "20 W Kinzie St\nChicago, IL"],
  moms: ["12 Maple Ave", "12 Maple Ave\nNaperville, IL"],
  gym: ["Fulton Gym", "500 W Fulton St\nChicago, IL"],
  diner: ["Golden Nugget Pancake House", "3750 N Clark St\nChicago, IL"],
  hotel: ["Hotel Rossio", "Praca Dom Pedro IV\nLisboa"],
  palace: ["Pena Palace", "Estrada da Pena\nSintra"],
  lodge: ["Starved Rock Lodge", "2668 E 873 Rd\nUtica, IL"],
  gas: ["Shell", "1 Main St\nDes Moines, IA"],
  motel: ["Shell", "9 Second Ave\nKearney, NE"],
  house: ["22 Elm St", "22 Elm St\nDenver, CO"],
};
const byId = new Map(Object.entries(PLACES).map(([key, place]: [string, any]) => [place.id, { key, ...place }]));
const months = new Map<string, unknown[]>();
for (const one of madeUpVisits()) {
  const place = byId.get(one.visit.topCandidate.placeId) as any;
  const [name, address] = NAMES[place.key] ?? [undefined, undefined];
  const from = new Date(one.startTime).toISOString();
  const key = from.slice(0, 7);
  months.set(key, [
    ...(months.get(key) ?? []),
    { activitySegment: { duration: { startTimestamp: from, endTimestamp: from }, activityType: "WALKING" } },
    { placeVisit: { location: { placeId: place.id, latitudeE7: e7(place.spot[0]), longitudeE7: e7(place.spot[1]), name, address, semanticType: place.type ? `TYPE_${place.type.split("_")[1]}` : "TYPE_SEARCHED_ADDRESS" }, duration: { startTimestamp: from, endTimestamp: new Date(one.endTime).toISOString() } } },
  ]);
}
writeFileSync(`${out}/months.json`, JSON.stringify([...months].map(([month, timelineObjects]) => [month, { timelineObjects }])));

// Ten years of somebody who gets around: 30 000 visits to 4 000 spots, and what a phone writes in between.
const big: unknown[] = [];
let at = Date.parse("2016-01-01T06:00:00Z");
let seed = 7;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
for (let n = 0; n < 30000; n++) {
  const spot = n % 3 === 0 ? 0 : Math.floor(random() ** 3 * 4000);
  const [from, to] = [at, at + (n % 3 === 0 ? 9 : 1) * 3_600_000];
  at = to + 30 * 60_000;
  const iso = (ms: number) => new Date(ms - 6 * 3_600_000).toISOString().replace("Z", "-06:00");
  const [lat, lng] = [41.88 + ((spot * 37) % 400) / 2000 - 0.1, -87.7 + ((spot * 91) % 400) / 2000 - 0.1];
  big.push({ startTime: iso(from), endTime: iso(to), startTimeTimezoneUtcOffsetMinutes: -360, endTimeTimezoneUtcOffsetMinutes: -360, visit: { hierarchyLevel: 0, probability: 0.7, topCandidate: { placeId: `ChIJ_big_${spot}`, semanticType: spot === 0 ? "INFERRED_HOME" : "UNKNOWN", probability: 0.5, placeLocation: { latLng: `${lat.toFixed(7)}°, ${lng.toFixed(7)}°` } } } });
  big.push({ startTime: iso(to), endTime: iso(at), timelinePath: Array.from({ length: 24 }, (_, i) => ({ point: `${(lat + i / 1e4).toFixed(7)}°, ${lng.toFixed(7)}°`, time: iso(to + i * 60_000) })) });
}
writeFileSync(`${out}/big.json`, JSON.stringify({ semanticSegments: big, rawSignals: [], userLocationProfile: {} }));
