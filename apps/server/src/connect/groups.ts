import type { PhotoRef } from "@forget-me-not/schema";
import { lookThrough, MOST_PHOTOS, OFTEN_DAYS, refTo, type Spot, spread } from "./history.ts";
import type { ImmichAlbum, ImmichPhoto, Town } from "./immich.ts";
import { distance, middle, mostCommon, type Point, pointOf, SAME_SPOT_M } from "./stops.ts";

/**
 * Old photos put into groups to write a few words about, by rules alone: no
 * database and no network. An album is a group already, a day at a time. Away
 * from home a day in a town is one, and at home whatever was taken in one go.
 * The ones most likely worth a few words come first.
 */

/** Taken after midnight, it is still of that evening. */
const DAY_ENDS_MS = 4 * 3_600_000;
/** At home, photos with no more than this between them are from one outing. */
const SAME_OUTING_MS = 60 * 60_000;
/** An album is about one occasion when nearly all of it was taken within this many days. Any other collects something. */
const OCCASION_DAYS = 60;
const NEARLY_ALL = 0.75;
/** What holds more of a library than this says nothing about any of it. */
const EVERYTHING = 0.2;
/** Folders that a phone or its apps make, and that Immich takes over as albums. */
const FOLDER =
  /^(?:camera(?: ?roll)?|dcim|\d{3}[a-z_]+|screen ?(?:shots?|recordings?|captures?)|recents?|recently added|favou?rites?|all(?: photos)?|photos?|pictures|images?|movies|videos?|live photos|selfies|portrait|bursts?|panoramas?|downloads?|bluetooth|saved(?: (?:pictures|photos|images))?|whatsapp.*|telegram.*|signal.*|messenger.*|messages|instagram.*|facebook.*|snapchat.*|twitter.*|tiktok.*|reddit.*|discord.*|viber.*|line|wechat.*|weixin|kakaotalk.*|imported|uploads?)$/i;
/** Someone on this many days and in this share of them is part of your days, and says nothing about one of them. */
const USUAL_DAYS = 30;
const USUAL_SHARE = 0.2;
/** At home with nobody in them, fewer photos than this are hardly worth a word. */
const MANY = 6;
/** One photo on the way through another town is no trip. */
const TRIP_PHOTOS = 10;
/** Nobody goes through more than this. The rest comes up once these are done. */
const MOST_GROUPS = 1000;

const DAY_MS = 86_400_000;

export interface PhotoGroup {
  /** The day it is about. */
  date: string;
  /** When the first and the last were taken, as the clock read there. */
  from: string;
  to: string;
  /** The album it is from, or that is about the trip it is part of. */
  album: { id: string; name: string } | null;
  /** What is gone through together, day by day: an album, or a trip. Its own for any other group. */
  set: string;
  /** Where you were away, with the key that towns have in the photo import. */
  town: (Town & { key: string; center: Point }) | null;
  /** Where all of it was taken. Null when that was in several places, or is not known. */
  spot: Point | null;
  /** Everyone recognized, whoever is in most of it first. */
  people: ImmichPhoto["people"];
  /** Enough of them to know the day by. */
  photos: PhotoRef[];
  /** The one to look at first. */
  lead: string;
  photoIds: string[];
  videos: number;
}

/** What was taken in one go, or on one day in one town, before it is known what it is a part of. */
interface Take {
  date: string;
  town: string | null;
  photos: ImmichPhoto[];
  album: ImmichAlbum | null;
}

const daysBetween = (a: string, b: string) => Math.abs(Date.parse(b) - Date.parse(a)) / DAY_MS;
const startOf = (photos: readonly ImmichPhoto[]) => Date.parse(photos[0]?.takenAt ?? "");
const endOf = (photos: readonly ImmichPhoto[]) => Date.parse(photos.at(-1)?.takenAt ?? "");
const inOrder = (photos: readonly ImmichPhoto[]) => photos.toSorted((a, b) => (a.takenAt < b.takenAt ? -1 : 1));

/**
 * `nobody` are the people of Immich who say nothing: yourself, and whoever you
 * left out. The first group is the one to write about first.
 */
export function groupsIn(photos: readonly ImmichPhoto[], albums: readonly ImmichAlbum[], nobody: ReadonlySet<string>): PhotoGroup[] {
  const own = new Map(photos.map((photo) => [photo.id, photo]));
  const { spots, towns } = lookThrough(photos.map((photo) => ({ ...photo, takenLocal: new Date(Date.parse(`${photo.takenLocal}Z`) - DAY_ENDS_MS).toISOString().slice(0, 19) })), () => null);
  const dateOf = new Map(spots.flatMap(({ date, photos: its }) => its.map(({ id }) => [id, date] as const)));
  const { occasions, collections } = sorted(albums, dateOf);
  const usual = usualPeople(spots);

  const takes = takesIn(spots, occasions).map((take) => ({ ...take, photos: take.photos.map(({ id }) => own.get(id) as ImmichPhoto) }));
  const setOf = setsOf(takes);
  const groups = takes.flatMap((take): (PhotoGroup & { worth: number })[] => {
    const { date, town, photos: its } = take;
    const collection = its.map(({ id }) => collections.get(id)).find((album) => album !== undefined) ?? null;
    const album = take.album ?? collection;
    const people = peopleIn(its).filter(({ id }) => !nobody.has(id));
    const known = people.filter(({ id }) => !usual.has(id)).length;
    if (!album && town === null && known === 0 && its.length < MANY) return [];
    const picked = pick(its, new Set(album?.photoIds ?? []));
    const there = town === null ? undefined : towns.get(town);
    const [first, last] = [its[0], its.at(-1)];
    if (!first || !last) return [];
    return [
      {
        date,
        from: first.takenLocal,
        to: last.takenLocal,
        album: album && { id: album.id, name: album.name },
        set: setOf.get(take) ?? `day:${first.id}`,
        town: town !== null && there ? { ...there.town, key: town, center: there.center } : null,
        spot: spotOf(its),
        people,
        photos: picked.map(refTo),
        lead: leadOf(picked, nobody).id,
        photoIds: its.map(({ id }) => id),
        videos: its.filter(({ kind }) => kind === "video").length,
        worth: Math.min(known, 4) * 10 + Math.min(its.length, 60) / 3 + (town === null ? 0 : 8) + (collection ? 12 : 0),
      },
    ];
  });
  return ordered(groups).slice(0, MOST_GROUPS).map(({ worth: _, ...group }) => group);
}

/** Which album each photo is in: one about an occasion, or one that collects something over the years. */
function sorted(albums: readonly ImmichAlbum[], dateOf: ReadonlyMap<string, string>): { occasions: Map<string, ImmichAlbum[]>; collections: Map<string, ImmichAlbum> } {
  const occasions = new Map<string, ImmichAlbum[]>();
  const collections = new Map<string, ImmichAlbum>();
  // Of two, the smaller one says more.
  for (const album of albums.filter(({ name }) => !FOLDER.test(name.trim())).toSorted((a, b) => a.photoIds.length - b.photoIds.length)) {
    const its = album.photoIds.filter((id) => dateOf.has(id));
    const dates = its.map((id) => dateOf.get(id) as string).sort();
    let best = { count: 0, from: "", to: "" };
    for (let [from, to] = [0, 0]; to < dates.length; to++) {
      while (daysBetween(dates[from] as string, dates[to] as string) > OCCASION_DAYS) from += 1;
      if (to - from + 1 > best.count) best = { count: to - from + 1, from: dates[from] as string, to: dates[to] as string };
    }
    if (best.count >= its.length * NEARLY_ALL) {
      for (const id of its) {
        const date = dateOf.get(id) as string;
        if (date >= best.from && date <= best.to) occasions.set(id, [...(occasions.get(id) ?? []), album]);
      }
    } else if (its.length <= dateOf.size * EVERYTHING) for (const id of its) if (!collections.has(id)) collections.set(id, album);
  }
  return { occasions, collections };
}

/** Whoever is there all the time. */
function usualPeople(spots: readonly Spot[]): Set<string> {
  const days = new Map<string, Set<string>>();
  for (const { date, photos } of spots) for (const { id } of photos.flatMap(({ people }) => people)) days.set(id, (days.get(id) ?? new Set()).add(date));
  const all = new Set(spots.map(({ date }) => date)).size;
  return new Set([...days].filter(([, { size }]) => size > OFTEN_DAYS || (size > USUAL_DAYS && size > all * USUAL_SHARE)).map(([id]) => id));
}

/** Each day in what was taken in one go. All that one album has of a day is one, along with what was taken right around it. */
function takesIn(spots: readonly Spot[], occasions: ReadonlyMap<string, ImmichAlbum[]>): Take[] {
  return [...Map.groupBy(spots, ({ date }) => date)].flatMap(([date, its]) => {
    const takes: Take[] = [...Map.groupBy(its.filter(({ town }) => town !== null), ({ town }) => town)].map(([town, there]) => ({ date, town, photos: inOrder(there.flatMap(({ photos }) => photos)), album: null }));
    for (const { photos } of its.filter(({ town }) => town === null)) {
      const before = takes.at(-1);
      if (before?.town === null && startOf(photos) - endOf(before.photos) <= SAME_OUTING_MS) before.photos.push(...photos);
      else takes.push({ date, town: null, photos: [...photos], album: null });
    }

    const counts = new Map<string, number>();
    for (const { id } of its.flatMap(({ photos }) => photos)) for (const album of occasions.get(id) ?? []) counts.set(album.id, (counts.get(album.id) ?? 0) + 1);
    const together = new Map<string, Take>();
    return takes.flatMap((take) => {
      const from = take.photos.flatMap(({ id }) => occasions.get(id) ?? []);
      // The one that has the most of it, and then the most of the whole day.
      const albumId = mostCommon(from.toSorted((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0)).map(({ id }) => id));
      if (albumId === null) return [take];
      const there = together.get(albumId);
      if (there) {
        // Two towns on one day of a trip: the one with more photos is where it was.
        if (take.town !== null && (there.town === null || take.photos.length > there.photos.length)) there.town = take.town;
        there.photos = inOrder([...there.photos, ...take.photos]);
        return [];
      }
      take.album = from.find(({ id }) => id === albumId) ?? null;
      together.set(albumId, take);
      return [take];
    });
  });
}

/** What each is gone through with. Days away that follow each other are a trip, and an album about some of it is about all of it. */
function setsOf(takes: readonly Take[]): Map<Take, string> {
  const sets = new Map<Take, string>();
  const away = takes.filter(({ town }) => town !== null).toSorted((a, b) => (a.date < b.date ? -1 : 1));
  let trip: Take[] = [];
  const finish = () => {
    const inAlbum = trip.filter(({ album }) => album !== null);
    for (const take of trip.filter(({ album }) => album === null)) {
      const nearest = inAlbum.toSorted((a, b) => daysBetween(a.date, take.date) - daysBetween(b.date, take.date))[0];
      if (nearest) take.album = nearest.album;
      else sets.set(take, `trip:${trip[0]?.date}`);
    }
  };
  for (const take of away) {
    if (trip.length > 0 && daysBetween(trip.at(-1)?.date ?? "", take.date) > 2) {
      finish();
      trip = [];
    }
    trip.push(take);
  }
  finish();
  for (const take of takes) if (take.album) sets.set(take, `album:${take.album.id}`);
  return sets;
}

/** Albums, then trips, each with the latest first and day by day, and then whatever tells the most. */
function ordered<T extends PhotoGroup & { worth: number }>(groups: readonly T[]): T[] {
  const sets = [...Map.groupBy(groups, ({ set }) => set)].map(([set, its]) => {
    const isTrip = set.startsWith("trip:") && (new Set(its.map(({ date }) => date)).size > 1 || its.reduce((sum, { photoIds }) => sum + photoIds.length, 0) >= TRIP_PHOTOS);
    const rank = set.startsWith("album:") ? 0 : isTrip ? 1 : 2;
    const days = its.toSorted((a, b) => (a.from < b.from ? -1 : 1));
    return { rank, worth: rank === 2 ? Math.max(...its.map(({ worth }) => worth)) : 0, first: days[0]?.from ?? "", its: days };
  });
  return sets.sort((a, b) => a.rank - b.rank || b.worth - a.worth || (a.first > b.first ? -1 : 1)).flatMap(({ its }) => its);
}

/** Everyone recognized, whoever is in most of the photos first. */
function peopleIn(photos: readonly ImmichPhoto[]): ImmichPhoto["people"] {
  const seen = new Map<string, { id: string; name: string; times: number }>();
  for (const person of photos.flatMap(({ people }) => people)) seen.set(person.id, { ...person, times: (seen.get(person.id)?.times ?? 0) + 1 });
  return [...seen.values()].sort((a, b) => b.times - a.times || a.name.localeCompare(b.name)).map(({ id, name }) => ({ id, name }));
}

function spotOf(photos: readonly ImmichPhoto[]): Point | null {
  const points = photos.flatMap((photo) => pointOf(photo) ?? []);
  const center = middle(points);
  return center && points.every((point) => distance(point, center) <= SAME_SPOT_M) ? center : null;
}

/** The ones you put in the album, then the ones with someone in them, then some of the rest. */
function pick(photos: readonly ImmichPhoto[], chosen: ReadonlySet<string>): ImmichPhoto[] {
  const picked: ImmichPhoto[] = [];
  const ofAlbum = photos.filter(({ id }) => chosen.has(id));
  const others = photos.filter(({ id }) => !chosen.has(id));
  for (const some of [ofAlbum, others.filter(({ people }) => people.length > 0), others.filter(({ people }) => people.length === 0)]) picked.push(...spread(some, MOST_PHOTOS - picked.length));
  return inOrder(picked);
}

/** The one with the most people in it, and otherwise one from the middle. */
function leadOf(photos: readonly ImmichPhoto[], nobody: ReadonlySet<string>): ImmichPhoto {
  const still = photos.filter(({ kind }) => kind === "photo");
  const all = still.length > 0 ? still : photos;
  const count = ({ people }: ImmichPhoto) => people.filter(({ id }) => !nobody.has(id)).length;
  const most = Math.max(...all.map(count));
  return (most > 0 ? all.find((photo) => count(photo) === most) : all[Math.floor(all.length / 2)]) as ImmichPhoto;
}
