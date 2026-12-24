import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { groupsIn, type PhotoGroup } from "../src/connect/groups.ts";
import type { ImmichAlbum, ImmichPhoto, Town } from "../src/connect/immich.ts";

const at = (name: string, region: string, country: string, latitude: number, longitude: number) => ({ town: { name, region, country } satisfies Town, latitude, longitude });
const AUSTIN = at("Austin", "Texas", "United States", 30.2672, -97.7431);
/** Across town, a few kilometres away. */
const ZILKER = { ...AUSTIN, latitude: 30.2669, longitude: -97.7729 };
const DENVER = at("Denver", "Colorado", "United States", 39.7392, -104.9903);
const TOKYO = at("Tokyo", "Tokyo", "Japan", 35.6764, 139.65);
const ASAKUSA = { ...TOKYO, latitude: 35.7148, longitude: 139.7967 };
const OSAKA = at("Osaka", "Osaka", "Japan", 34.6937, 135.5023);
type Place = typeof AUSTIN;

const GRANDMA = { id: randomUUID(), name: "Grandma" };
const SAM = { id: randomUUID(), name: "Sam" };
const PAT = { id: randomUUID(), name: "Pat" };
const RILEY = { id: randomUUID(), name: "Riley" };
type People = ImmichPhoto["people"];

/** "2023-01-01" and so many days on. */
const after = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const photo = (moment: string, where: Place | null, people: People = [], extra: Partial<ImmichPhoto> = {}): ImmichPhoto => ({
  id: randomUUID(),
  kind: "photo",
  takenAt: `${moment}:00.000Z`,
  takenLocal: `${moment}:00`,
  latitude: where?.latitude ?? null,
  longitude: where?.longitude ?? null,
  area: null,
  town: where?.town ?? null,
  isFromCamera: true,
  byteSize: null,
  app: null,
  people,
  ...extra,
});
/** So many of them, two minutes apart. */
const some = (count: number, moment: string, where: Place | null, people: People = []) =>
  Array.from({ length: count }, (_, n) => photo(new Date(Date.parse(`${moment}:00Z`) + n * 120_000).toISOString().slice(0, 16), where, people));
/** At home in Austin, one photo every fifth day through 2023, with nobody in it. */
const home = () => Array.from({ length: 73 }, (_, n) => photo(`${after("2023-01-01", n * 5)}T12:00`, AUSTIN));

const album = (name: string, photos: readonly ImmichPhoto[]): ImmichAlbum => ({ id: randomUUID(), name, photoIds: photos.map(({ id }) => id) });
const inWords = ({ date, album: from, town, people, photoIds }: PhotoGroup) =>
  [date, from?.name, town?.name, `${photoIds.length} photos`, people.length > 0 ? `with ${people.map(({ name }) => name).join(", ")}` : null].filter(Boolean).join(" · ");
const groups = (photos: ImmichPhoto[], albums: ImmichAlbum[] = [], nobody: string[] = []) => groupsIn(photos, albums, new Set(nobody));

describe("old photos in groups", () => {
  it("go through an album day by day, and take the rest of the trip along", () => {
    const days = ["2024-04-03", "2024-04-04", "2024-04-05", "2024-04-06", "2024-04-08"].map((date) => [...some(2, `${date}T10:00`, TOKYO), ...some(3, `${date}T17:00`, ASAKUSA)]);
    // One or two of each day are in the album, and none of the last two.
    const japan = album("Japan 2024", days.slice(0, 3).flatMap((day) => [day[0], day[4]].flatMap((one) => one ?? [])));
    const found = groups([...home(), ...days.flat()], [japan]);
    expect(found.map(inWords)).toEqual([
      "2024-04-03 · Japan 2024 · Tokyo · 5 photos",
      "2024-04-04 · Japan 2024 · Tokyo · 5 photos",
      "2024-04-05 · Japan 2024 · Tokyo · 5 photos",
      "2024-04-06 · Japan 2024 · Tokyo · 5 photos",
      "2024-04-08 · Japan 2024 · Tokyo · 5 photos",
    ]);
    expect(new Set(found.map(({ set }) => set))).toEqual(new Set([`album:${japan.id}`]));
  });

  it("go through a trip without one the same way, a town at a time", () => {
    const trip = [...some(3, "2023-08-10T09:00", TOKYO), ...some(3, "2023-08-10T19:00", OSAKA), ...some(1, "2023-08-11T12:00", OSAKA, [SAM]), ...some(4, "2023-10-01T12:00", DENVER), ...some(1, "2023-10-02T12:00", DENVER)];
    const found = groups([...home(), ...trip]);
    expect(found.map(inWords)).toEqual([
      "2023-10-01 · Denver · 4 photos",
      "2023-10-02 · Denver · 1 photos",
      "2023-08-10 · Tokyo · 3 photos",
      "2023-08-10 · Osaka · 3 photos",
      "2023-08-11 · Osaka · 1 photos · with Sam",
    ]);
    expect(found.map(({ set }) => set)).toEqual(["trip:2023-10-01", "trip:2023-10-01", "trip:2023-08-10", "trip:2023-08-10", "trip:2023-08-10"]);
    expect(found[0]?.album).toBeNull();
  });

  it("have everything from one afternoon in an album's group, whether it is in the album or not", () => {
    const party = [...some(5, "2023-03-14T15:00", AUSTIN, [GRANDMA]), ...some(3, "2023-03-14T15:40", ZILKER)];
    const later = some(2, "2023-03-14T21:00", AUSTIN, [SAM]);
    const found = groups([...home(), ...party, ...later], [album("Grandma turns 80", party.slice(0, 2))]);
    expect(found.map(inWords)).toEqual(["2023-03-14 · Grandma turns 80 · 8 photos · with Grandma", "2023-03-14 · 2 photos · with Sam"]);
  });

  it("make one of all that an album has of a day at home", () => {
    const work = [...some(2, "2023-06-01T09:00", AUSTIN), ...some(2, "2023-06-01T18:00", AUSTIN), ...some(1, "2023-06-05T18:00", AUSTIN)];
    expect(groups([...home(), ...work], [album("New kitchen", work)]).map(inWords)).toEqual(["2023-06-01 · New kitchen · 4 photos", "2023-06-05 · New kitchen · 1 photos"]);
  });

  it("are what was taken in one go at home, also past midnight", () => {
    const zoo = some(7, "2023-05-06T10:00", ZILKER);
    const dinner = some(2, "2023-05-06T19:00", AUSTIN, [SAM]);
    const market = [...some(3, "2023-05-13T10:00", AUSTIN), ...some(3, "2023-05-13T10:50", ZILKER)];
    const party = [...some(4, "2023-12-31T23:20", AUSTIN, [PAT]), ...some(3, "2024-01-01T00:20", AUSTIN)];
    const found = groups([...home(), ...zoo, ...dinner, ...market, ...party]).map(inWords);
    expect(found.sort()).toEqual(["2023-05-06 · 2 photos · with Sam", "2023-05-06 · 7 photos", "2023-05-13 · 6 photos", "2023-12-31 · 7 photos · with Pat"]);
  });

  it("leave out a few photos with nobody in them", () => {
    expect(groups([...home(), ...some(5, "2023-05-06T10:00", ZILKER)])).toEqual([]);
    expect(groups([...home(), ...some(6, "2023-05-06T10:00", ZILKER)])).toHaveLength(1);
    // A camera that does not know where it is counts as well.
    expect(groups([...home(), ...some(6, "2021-05-06T10:00", null)])).toHaveLength(1);
  });

  it("do not count someone who is always there, nor you", () => {
    const daily = Array.from({ length: 90 }, (_, n) => photo(`${after("2023-01-02", n * 4)}T18:00`, AUSTIN, [RILEY]));
    const found = groups([...home(), ...daily, photo("2023-05-07T19:00", AUSTIN, [SAM, RILEY]), photo("2023-05-20T19:00", AUSTIN, [PAT])], [], [PAT.id]);
    // Riley is still named where there is something to tell.
    expect(found.map(inWords)).toEqual(["2023-05-07 · 1 photos · with Riley, Sam"]);
  });

  it("have the name of an album over years, but no days to go through", () => {
    const hikes = ["2019-05-01", "2020-06-01", "2021-07-01"].flatMap((date) => some(3, `${date}T10:00`, ZILKER));
    const found = groups([...home(), ...hikes], [album("Hikes", hikes)]);
    expect(found.map(inWords)).toEqual(["2021-07-01 · Hikes · 3 photos", "2020-06-01 · Hikes · 3 photos", "2019-05-01 · Hikes · 3 photos"]);
    expect(new Set(found.map(({ set }) => set)).size).toBe(3);
  });

  it("do not mind a scan in the album", () => {
    const party = some(8, "2023-03-14T15:00", AUSTIN);
    const scans = [photo("1962-07-01T12:00", null, [GRANDMA]), photo("1986-05-01T12:00", null)];
    const found = groups([...home(), ...party, ...scans], [album("Grandma turns 80", [...party, ...scans])]);
    expect(found.map(inWords)).toEqual(["2023-03-14 · Grandma turns 80 · 8 photos", "1962-07-01 · 1 photos · with Grandma"]);
  });

  it("take no folder of a phone for an album, nor one with everything in it", () => {
    const all = [...home(), ...some(6, "2023-05-06T10:00", ZILKER)];
    for (const name of ["Camera", "camera roll", "WhatsApp Images", "Screenshots", "Recents", "My iPhone"]) expect(groups(all, [album(name, all)]).map(inWords)).toEqual(["2023-05-06 · 6 photos"]);
    expect(groups(all, [album("Instagram", all.slice(-3))]).map(inWords)).toEqual(["2023-05-06 · 6 photos"]);
  });

  it("know which of two albums a day is in", () => {
    const days = ["2024-04-03", "2024-04-04"].map((date) => some(6, `${date}T10:00`, TOKYO));
    const [first = [], second = []] = days;
    const albums = [album("Temples", second.slice(0, 2)), album("Japan 2024", [...first, ...second.slice(0, 4)])];
    expect(groups([...home(), ...days.flat()], albums).map(inWords)).toEqual(["2024-04-03 · Japan 2024 · Tokyo · 6 photos", "2024-04-04 · Japan 2024 · Tokyo · 6 photos"]);
  });

  it("begin with albums, then trips, then what tells the most", () => {
    const cabin = some(2, "2020-02-01T10:00", AUSTIN);
    const party = some(3, "2023-03-14T15:00", AUSTIN);
    const photos = [
      ...some(2, "2023-01-07T19:00", AUSTIN, [SAM]),
      ...some(20, "2023-02-11T14:00", ZILKER, [SAM, PAT, GRANDMA]),
      ...some(40, "2023-04-01T20:00", AUSTIN),
      ...some(2, "2023-09-01T10:00", DENVER),
      ...some(2, "2023-09-02T10:00", DENVER),
      ...some(1, "2023-11-01T10:00", DENVER),
    ];
    expect(groups([...home(), ...cabin, ...party, ...photos], [album("Cabin", cabin), album("Party", party)]).map(inWords)).toEqual([
      "2023-03-14 · Party · 3 photos",
      "2020-02-01 · Cabin · 2 photos",
      "2023-09-01 · Denver · 2 photos",
      "2023-09-02 · Denver · 2 photos",
      "2023-02-11 · 20 photos · with Grandma, Pat, Sam",
      "2023-04-01 · 40 photos",
      "2023-01-07 · 2 photos · with Sam",
      // One photo on the way through is no trip worth coming first.
      "2023-11-01 · Denver · 1 photos",
    ]);
  });

  it("show the ones of the album first, and begin with the one that has the most people in it", () => {
    const day = [...some(50, "2024-04-03T09:00", TOKYO), photo("2024-04-03T15:00", TOKYO, [SAM]), photo("2024-04-03T15:02", TOKYO, [SAM, PAT]), photo("2024-04-03T15:04", TOKYO)];
    const chosen = [3, 17, 31, 44].flatMap((n) => day[n] ?? []);
    const [group] = groups([...home(), ...day], [album("Japan 2024", chosen)]);
    expect(group?.photoIds).toHaveLength(53);
    expect(group?.photos).toHaveLength(24);
    const shown = group?.photos.map(({ id }) => id) ?? [];
    expect(chosen.every(({ id }) => shown.includes(id))).toBe(true);
    expect(group?.photos.map(({ takenAt }) => takenAt)).toEqual(group?.photos.map(({ takenAt }) => takenAt).sort());
    expect(group?.lead).toBe(day[51]?.id);
    expect(group).toMatchObject({ from: "2024-04-03T09:00:00", to: "2024-04-03T15:04:00", videos: 0 });
  });

  it("know the spot only when all of it was in one place", () => {
    const [here] = groups([...home(), ...some(6, "2023-05-06T10:00", ZILKER)]);
    expect(here?.spot?.latitude).toBeCloseTo(ZILKER.latitude);
    const [around] = groups([...home(), ...some(3, "2023-05-13T10:00", AUSTIN), ...some(3, "2023-05-13T10:30", ZILKER)]);
    expect(around?.spot).toBeNull();
  });

  it("say nothing without photos", () => {
    expect(groups([], [album("Empty", [])])).toEqual([]);
  });
});
