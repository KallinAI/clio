/**
 * Two made-up years of somebody's Timeline, as an Android phone exports them: a
 * flat in Chicago, Sundays at Mom's, a week in Lisbon, a day in the hills, and
 * then a move to Denver.
 */
interface Place {
  id: string;
  spot: [latitude: number, longitude: number];
  timezone: string;
  type?: string;
}

const [CHICAGO, DENVER, LISBON] = ["America/Chicago", "America/Denver", "Europe/Lisbon"];
export const PLACES = {
  flat: { id: "ChIJ_flat", spot: [41.879, -87.636], timezone: CHICAGO },
  office: { id: "ChIJ_office", spot: [41.8858, -87.6229], timezone: CHICAGO, type: "INFERRED_WORK" },
  moms: { id: "ChIJ_moms", spot: [41.7508, -88.1535], timezone: CHICAGO },
  gym: { id: "ChIJ_gym", spot: [41.8892, -87.6414], timezone: CHICAGO },
  diner: { id: "ChIJ_diner", spot: [41.9484, -87.6553], timezone: CHICAGO },
  // Next door to the diner.
  bar: { id: "ChIJ_bar", spot: [41.9486, -87.6556], timezone: CHICAGO },
  // Down the street from Mom's house.
  bakery: { id: "ChIJ_bakery", spot: [41.7511, -88.1535], timezone: CHICAGO },
  lodge: { id: "ChIJ_lodge", spot: [41.3187, -88.9948], timezone: CHICAGO },
  gas: { id: "ChIJ_gas", spot: [41.5868, -93.625], timezone: CHICAGO },
  motel: { id: "ChIJ_motel", spot: [40.6995, -99.0832], timezone: CHICAGO },
  hotel: { id: "ChIJ_hotel", spot: [38.7139, -9.1394], timezone: LISBON },
  palace: { id: "ChIJ_palace", spot: [38.7876, -9.3906], timezone: LISBON },
  milwaukee: { id: "ChIJ_milwaukee", spot: [43.0389, -87.9065], timezone: CHICAGO },
  house: { id: "ChIJ_house", spot: [39.7392, -104.9903], timezone: DENVER, type: "INFERRED_HOME" },
} satisfies Record<string, Place>;
type At = keyof typeof PLACES;

/** Minutes a clock there is ahead of London's. */
function aheadAt(timezone: string, at: number): number {
  const [, sign, hours, minutes] = /GMT([+-])(\d{2}):(\d{2})/.exec(new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longOffset" }).format(at)) ?? [];
  return (sign === "-" ? -1 : 1) * (Number(hours ?? 0) * 60 + Number(minutes ?? 0));
}
const written = (minutes: number) => `${minutes < 0 ? "-" : "+"}${String(Math.floor(Math.abs(minutes) / 60)).padStart(2, "0")}:${String(Math.abs(minutes) % 60).padStart(2, "0")}`;

/** A visit, from when to when by the clock there: "2018-03-04T12:00". */
export function visit(at: At, from: string, to: string) {
  const { id, spot, timezone, type = "UNKNOWN" }: Place = PLACES[at];
  const [startsAhead, endsAhead] = [from, to].map((local) => aheadAt(timezone, Date.parse(`${local}Z`))) as [number, number];
  return {
    startTime: `${from}:00.000${written(startsAhead)}`,
    endTime: `${to}:00.000${written(endsAhead)}`,
    startTimeTimezoneUtcOffsetMinutes: startsAhead,
    endTimeTimezoneUtcOffsetMinutes: endsAhead,
    visit: { hierarchyLevel: 0, probability: 0.8, topCandidate: { placeId: id, semanticType: type, probability: 0.6, placeLocation: { latLng: `${spot[0]}°, ${spot[1]}°` } } },
  };
}

export const day = (date: string, days = 0) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
const TRIP = ["2018-09-08", "2018-09-14"] as const;
const MOVE = "2019-06-01";
const THANKSGIVING = ["2019-11-27", "2019-12-01"] as const;

export function madeUpVisits() {
  const all: ReturnType<typeof visit>[] = [];
  for (let date = "2018-01-01"; date <= "2019-12-31"; date = day(date, 1)) {
    const next = day(date, 1);
    const weekday = new Date(date).getUTCDay();
    if (date >= TRIP[0] && date <= TRIP[1]) {
      if (date < TRIP[1]) all.push(visit("hotel", `${date}T${date === TRIP[0] ? "10:00" : "19:30"}`, `${next}T${next === TRIP[1] ? "11:00" : "09:30"}`));
      if (date === "2018-09-11") all.push(visit("palace", `${date}T10:30`, `${date}T18:00`));
      // Home again in the evening.
      if (date === TRIP[1]) all.push(visit("flat", `${date}T21:00`, `${next}T07:30`));
      continue;
    }
    if (date === MOVE) {
      all.push(visit("gas", `${date}T12:00`, `${date}T12:50`), visit("motel", `${date}T20:00`, `${next}T07:00`));
      continue;
    }
    if (date >= THANKSGIVING[0] && date <= THANKSGIVING[1]) {
      if (date === THANKSGIVING[0]) all.push(visit("moms", `${date}T15:00`, "2019-11-29T17:30"));
      if (date === "2019-11-29") all.push(visit("diner", `${date}T19:00`, `${date}T22:00`), visit("moms", `${date}T23:00`, `${THANKSGIVING[1]}T09:30`));
      if (date === THANKSGIVING[1]) all.push(visit("house", `${date}T17:00`, `${next}T07:30`));
      continue;
    }
    if (date > MOVE) {
      all.push(visit("house", `${date}T18:00`, `${next}T${next === THANKSGIVING[0] ? "05:00" : "07:30"}`));
      continue;
    }
    if (weekday >= 1 && weekday <= 5) all.push(visit("office", `${date}T08:30`, `${date}T17:15`));
    if (weekday === 1) all.push(visit("gym", `${date}T17:45`, `${date}T18:50`));
    if (weekday === 0 && Math.floor(Date.parse(date) / 86_400_000) % 14 < 7) all.push(visit("moms", `${date}T12:05`, `${date}T16:00`));
    if (weekday === 5 && Number(date.slice(8)) <= 7) all.push(visit("diner", `${date}T19:00`, `${date}T20:30`));
    if (date === "2018-10-13") all.push(visit("lodge", `${date}T12:30`, `${date}T13:10`));
    all.push(visit("flat", `${date}T${weekday === 5 ? "21:00" : "19:30"}`, `${next}T${next === TRIP[0] || next === MOVE ? "05:30" : "07:45"}`));
  }
  return all;
}

/** All of it as the file the phone makes, with what else is in one. */
export const madeUpTimeline = (visits = madeUpVisits()): string =>
  JSON.stringify({
    semanticSegments: visits.flatMap((one, at) => (at % 50 === 0 ? [{ startTime: one.startTime, endTime: one.endTime, timelinePath: [{ point: "41.9°, -87.65°", time: one.startTime }] }, one] : [one])),
    rawSignals: [],
    userLocationProfile: { frequentPlaces: [{ placeId: PLACES.house.id, placeLocation: "39.7392°, -104.9903°", label: "HOME" }] },
  });
