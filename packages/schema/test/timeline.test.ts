import { describe, expect, it } from "vitest";
import { isTimelineFile, readTimeline, type Timeline } from "../src/index.ts";

/** One evening told three times: by an Android phone, by an iPhone, and the way Google itself had it before. */
const android = {
  semanticSegments: [
    { startTime: "2024-05-03T16:00:00.000-05:00", endTime: "2024-05-03T18:00:00.000-05:00", timelinePath: [{ point: "41.8790°, -87.6360°", time: "2024-05-03T17:20:00.000-05:00" }] },
    {
      startTime: "2024-05-03T18:30:00.000-05:00",
      endTime: "2024-05-03T21:00:00.000-05:00",
      startTimeTimezoneUtcOffsetMinutes: -300,
      endTimeTimezoneUtcOffsetMinutes: -300,
      visit: { hierarchyLevel: 0, probability: 0.85, topCandidate: { placeId: "ChIJ_diner", semanticType: "UNKNOWN", probability: 0.45, placeLocation: { latLng: "41.9484°, -87.6553°" } } },
    },
    {
      startTime: "2024-05-03T21:00:00.000-05:00",
      endTime: "2024-05-03T21:25:00.000-05:00",
      activity: { start: { latLng: "41.9484°, -87.6553°" }, end: { latLng: "41.8790°, -87.6360°" }, distanceMeters: 8100.2, topCandidate: { type: "IN_SUBWAY", probability: 0.9 } },
    },
    {
      startTime: "2024-05-03T21:25:00.000-05:00",
      endTime: "2024-05-04T08:10:00.000-05:00",
      startTimeTimezoneUtcOffsetMinutes: -300,
      visit: { hierarchyLevel: 0, probability: 0.9, topCandidate: { placeId: "ChIJ_flat", semanticType: "INFERRED_HOME", probability: 0.9, placeLocation: { latLng: "41.8790°, -87.6360°" } } },
    },
    { startTime: "2024-05-01T00:00:00.000-05:00", endTime: "2024-05-09T00:00:00.000-05:00", timelineMemory: { trip: { distanceFromOriginKms: 800, destinations: [{ identifier: { placeId: "ChIJ_far" } }] } } },
  ],
  rawSignals: [{ position: { LatLng: "41.8790°, -87.6360°", accuracyMeters: 13, timestamp: "2024-05-03T18:31:00.000-05:00" } }],
  userLocationProfile: { frequentPlaces: [{ placeId: "ChIJ_flat", placeLocation: "41.8790°, -87.6360°", label: "HOME" }] },
};
const iphone = [
  { startTime: "2024-05-03T16:00:00.000Z", endTime: "2024-05-03T18:00:00.000Z", timelinePath: [{ point: "geo:41.879000,-87.636000", durationMinutesOffsetFromStartTime: "49" }] },
  {
    startTime: "2024-05-03T18:30:00.000-05:00",
    endTime: "2024-05-03T21:00:00.000-05:00",
    visit: { hierarchyLevel: "0", probability: "0.850000", topCandidate: { probability: "0.450000", semanticType: "Unknown", placeID: "ChIJ_diner", placeLocation: "geo:41.948400,-87.655300" } },
  },
  {
    startTime: "2024-05-03T21:00:00.000-05:00",
    endTime: "2024-05-03T21:25:00.000-05:00",
    activity: { start: "geo:41.948400,-87.655300", end: "geo:41.879000,-87.636000", distanceMeters: "8100.200000", topCandidate: { type: "in subway", probability: "0.900000" } },
  },
  {
    startTime: "2024-05-03T21:25:00.000-05:00",
    endTime: "2024-05-04T08:10:00.000-05:00",
    visit: { hierarchyLevel: "0", probability: "0.900000", topCandidate: { probability: "0.900000", semanticType: "Inferred Home", placeID: "ChIJ_flat", placeLocation: "geo:41.879000,-87.636000" } },
  },
];
const google = {
  timelineObjects: [
    {
      placeVisit: {
        location: { latitudeE7: 419484000, longitudeE7: -876553000, placeId: "ChIJ_diner", address: "10 Clark St\nChicago, IL 60613\nUSA", name: "Blue Door Diner", semanticType: "TYPE_SEARCHED_ADDRESS" },
        duration: { startTimestamp: "2024-05-03T23:30:00.123Z", endTimestamp: "2024-05-04T02:00:00Z" },
        placeConfidence: "HIGH_CONFIDENCE",
        otherCandidateLocations: [{ latitudeE7: 419480000, longitudeE7: -876550000, placeId: "ChIJ_next_door", name: "Next Door" }],
      },
    },
    { activitySegment: { startLocation: { latitudeE7: 419484000, longitudeE7: -876553000 }, duration: { startTimestamp: "2024-05-04T02:00:00Z", endTimestamp: "2024-05-04T02:25:00Z" }, activityType: "IN_SUBWAY" } },
    // From before 2022 the times are numbers, written as words.
    { placeVisit: { location: { latitudeE7: 418790000, longitudeE7: -876360000, placeId: "ChIJ_flat", semanticType: "TYPE_HOME" }, duration: { startTimestampMs: "1714789500000", endTimestampMs: "1714828200000" } } },
  ],
};

const read = (...files: unknown[]): Timeline => {
  const its = readTimeline(files.map((file) => JSON.stringify(file)));
  if ("problem" in its) throw new Error(its.problem);
  return its.timeline;
};
const problemWith = (...texts: string[]) => {
  const its = readTimeline(texts);
  return "problem" in its ? its.problem : null;
};

const DINNER = [0, Date.UTC(2024, 4, 3, 23, 30) / 1000, Date.UTC(2024, 4, 4, 2) / 1000];
const NIGHT = [1, Date.UTC(2024, 4, 4, 2, 25) / 1000, Date.UTC(2024, 4, 4, 13, 10) / 1000];
const diner = { id: "ChIJ_diner", latitude: 41.9484, longitude: -87.6553, name: null, address: null, as: null };
const flat = { id: "ChIJ_flat", latitude: 41.879, longitude: -87.636, name: null, address: null, as: "home" };

describe("reading a Timeline export", () => {
  it("has the places an Android phone says you stayed at, and nothing on the way", () => {
    expect(read(android)).toEqual({ spots: [diner, flat], visits: [[...DINNER, -300], [...NIGHT, -300]] });
  });

  it("reads the same out of what an iPhone writes, where numbers are words", () => {
    expect(read(iphone)).toEqual(read(android));
  });

  it("takes names and addresses from an export of the time when Google had it, which only says when it was in London", () => {
    expect(read(google)).toEqual({
      spots: [{ ...diner, name: "Blue Door Diner", address: "10 Clark St, Chicago, IL 60613, USA" }, flat],
      visits: [[...DINNER, null], [...NIGHT, null]],
    });
  });

  it("goes by the clock of the place when the time is written with another one", () => {
    const [, dinner] = android.semanticSegments;
    const abroad = { ...dinner, startTime: "2024-05-03T18:30:00.000-05:00", startTimeTimezoneUtcOffsetMinutes: 540 };
    expect(read({ semanticSegments: [abroad] }).visits).toEqual([[...DINNER, 540]]);
  });

  it("knows home by the label it has in the profile, whatever a visit says", () => {
    const visits = android.semanticSegments.map((segment) => (segment.visit ? { ...segment, visit: { ...segment.visit, topCandidate: { ...segment.visit.topCandidate, semanticType: "UNKNOWN" } } } : segment));
    expect(read({ ...android, semanticSegments: visits }).spots.map(({ as }) => as)).toEqual([null, "home"]);
    expect(read({ semanticSegments: visits }).spots.map(({ as }) => as)).toEqual([null, null]);
  });

  it("reads several files as one, and counts what is in two of them once", () => {
    expect(read(google, { timelineObjects: google.timelineObjects.slice(0, 1) }).visits).toHaveLength(2);
    // The phone knows no names, and Google's file does.
    expect(read(android, google).spots.map(({ name }) => name)).toEqual(["Blue Door Diner", null]);
  });

  it("finds the shops in the mall", () => {
    const [mall] = google.timelineObjects;
    const shop = { location: { latitudeE7: 419485000, longitudeE7: -876554000, placeId: "ChIJ_shop", name: "Corner Shoes" }, duration: { startTimestamp: "2024-05-04T00:00:00Z", endTimestamp: "2024-05-04T00:20:00Z" } };
    const its = read({ timelineObjects: [{ placeVisit: { ...mall?.placeVisit, childVisits: [shop] } }] });
    expect(its.spots.map(({ name }) => name)).toEqual(["Blue Door Diner", "Corner Shoes"]);
  });

  it("leaves out short stops, and what has no place or no time", () => {
    const visit = android.semanticSegments[1]?.visit;
    const at = (from: string, to: string) => ({ startTime: `2024-05-05T${from}:00.000-05:00`, endTime: `2024-05-05T${to}:00.000-05:00`, visit });
    const its = read({
      semanticSegments: [
        at("10:00", "10:09"),
        at("12:00", "12:10"),
        at("15:00", "14:00"),
        { ...at("16:00", "17:00"), startTime: null },
        { ...at("16:00", "17:00"), visit: { topCandidate: { placeId: "ChIJ_nowhere", placeLocation: { latLng: "0.0°, 0.0°" } } } },
        { ...at("16:00", "17:00"), visit: { topCandidate: { placeId: "ChIJ_nowhere" } } },
        null,
        "odd",
      ],
    });
    expect(its.visits.map(([, from]) => new Date(from * 1000).toISOString())).toEqual(["2024-05-05T17:00:00.000Z"]);
  });

  it("knows a place without an id by where it is", () => {
    const [mall] = google.timelineObjects;
    const nameless = { ...mall?.placeVisit, location: {}, centerLatE7: 419484000, centerLngE7: -876553000 };
    expect(read({ timelineObjects: [{ placeVisit: nameless }] }).spots).toEqual([{ ...diner, id: "at:41.9484,-87.6553" }]);
  });

  it("is in some of the files of a download, and not in the ones next to them", () => {
    const folder = "Takeout/Location History (Timeline)";
    expect([`${folder}/Semantic Location History/2019/2019_MAY.json`, "Takeout/Standortverlauf/Semantic Location History/2020/2020_MÄRZ.json", "2018_JANUARY.json", "Timeline.json", "location-history.json", "backup/Timeline (1).json"].filter((path) => !isTimelineFile(path))).toEqual([]);
    expect([`${folder}/Records.json`, `${folder}/Settings.json`, `${folder}/Timeline Edits.json`, "Takeout/Google Photos/Photos from 2019/IMG_20190504.jpg.json", "Takeout/archive_browser.html", "2019_MAY.json/"].filter(isTimelineFile)).toEqual([]);
  });

  it("says what is wrong with a file that has none of this", () => {
    expect(problemWith("Book Id,Title\n1,Dune")).toContain("no Timeline file");
    expect(problemWith('{"semanticSegments": [')).toContain("only a part of one");
    expect(problemWith('{"semanticSegments": []}', "[]", "7", "null")).toContain("no place in this file where you stayed");
    expect(problemWith('{"locations": [{"latitudeE7": 419484000, "longitudeE7": -876553000, "timestampMs": "1714789500000"}]}')).toContain("Semantic Location History");
  });
});
