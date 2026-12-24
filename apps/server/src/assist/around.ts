import { addDays, type EntryDTO, type EntryLinkDTO, type EventDTO, type EventRef, type LinkSource, type PhotoRef } from "@forget-me-not/schema";
import { and, asc, eq, inArray, ne, notInArray, or, sql } from "drizzle-orm";
import { type Connect, knownFaces, openImmich } from "../connect/connections.ts";
import { dayEvents } from "../connect/events.ts";
import { type Face, whoIs } from "../connect/faces.ts";
import { type ImmichPhoto, ImmichProblem } from "../connect/immich.ts";
import { type OnNote, onNotes } from "../connect/onNotes.ts";
import { peopleIn, placesAt } from "../connect/photos.ts";
import { groupStops, mostCommon, type Stop } from "../connect/stops.ts";
import type { Db, DbOrTx } from "../db/client.ts";
import { asked, type AskedAbout, days, entries, entryEvents, entryPhotos, notes, photoGroups, things } from "../db/schema.ts";
import { isUntouched } from "../placing.ts";
import { hydrateEntries } from "../queries.ts";
import { isNoStar, learnWhere, type NamedThing, sameNameThings } from "../things.ts";
import { changeEntry, dishesTo, freshThing, type NewThing, type Save } from "./change.ts";
import { saidNobody, settleByDay } from "./clarify.ts";
import { askEvent, askFace, askPhotos, askScreenshots, type Doubt } from "./doubts.ts";
import { LEFT_OUT } from "./guess.ts";
import { dropSettled, once, saidIn } from "./join.ts";
import { type Shot, type SortOfThing, whichShots } from "./screenshots.ts";
import { type Found, type FoundLink, type Moment, type Plan, type Told, whatElse } from "./signals.ts";

/**
 * Who was there and where, from the photos and the calendar of a day that the
 * assistant has gone over. signals.ts says which of them an entry is about.
 * Here they are read, and what they say goes on the entry. It says there where
 * it comes from (`from`), and is worked out anew each time: a photo may arrive
 * days later, or somebody in it gets a name only then.
 *
 * Screenshots of the day go on the entries they are about too, going by what is
 * written in them (screenshots.ts). They say nothing about who and where.
 *
 * Nothing you wrote is changed by it. An entry you changed or made yourself is
 * left alone, and what it has of photos and events is not given to another.
 *
 * A photo that is on a note is in Immich too, most often. It is not put on the
 * entry a second time, but it says when, where and with whom it was.
 *
 * Every function here is scoped to one owner. Nothing reads or writes across accounts.
 */

const HOUR = 3_600_000;
/** Until this hour of the night it is still the day before. */
const NIGHT_ENDS = 4;
/** Back at the same spot after a longer break, it is about something else. */
const BREAK_MS = HOUR;
/** So many questions about photos and plans wait at a time for one day, and so many about who is in photos for all days. */
const MOST_ASKED = 3;
/** After so many days nobody remembers what a photo was of, and those still on the phone have arrived. */
export const RECENT_DAYS = 14;

/** Some of a stop's photos, by themselves. */
interface Free extends Stop {
  /** The note they are on, for those that are. */
  onNote: string | null;
}

/** The stops of a day, each without the photos that are on a note, and those by themselves. One can be on several notes. */
function apart(stops: readonly Stop[], noted: readonly OnNote[]): Free[] {
  const notesWith = ({ id }: ImmichPhoto) => noted.flatMap(({ photoId, noteId }) => (photoId === id ? [noteId] : []));
  return stops.flatMap(({ photos, center }) =>
    [null, ...new Set(photos.flatMap(notesWith))].flatMap((onNote): Free[] => {
      const some = photos.filter((photo) => (onNote === null ? notesWith(photo).length === 0 : notesWith(photo).includes(onNote)));
      return some.length > 0 ? [{ photos: some, center, onNote }] : [];
    }),
  );
}

/** When something was, in hours since a day began, by a clock without a timezone. */
const hoursInto = (day: string, local: string) => (Date.parse(`${local.slice(0, 19)}Z`) - Date.parse(`${day}T00:00:00Z`)) / HOUR;

const isAtNight = (hour: number) => hour >= 0 && hour < NIGHT_ENDS;
/** Whether it was between getting up and going to bed, by hours since that day began. */
const isThatDay = (hour: number) => hour >= NIGHT_ENDS && hour < 24 + NIGHT_ENDS;

/** When a note was written, by the clock there: "2026-12-21T19:05:00". */
function clockAt({ capturedAt, timezone }: { capturedAt: string | Date; timezone: string }): string {
  const at = new Date(capturedAt);
  try {
    return new Intl.DateTimeFormat("sv-SE", { timeZone: timezone, dateStyle: "short", timeStyle: "medium" }).format(at).replace(" ", "T");
  } catch {
    return at.toISOString();
  }
}

// ---------------------------------------------------------------------------
// Photos and the calendar
// ---------------------------------------------------------------------------

/** A screenshot, with what is written in it. That is never kept. Null when it was not read: Immich did not say, or there are too many of them. */
interface Screenshot {
  photo: ImmichPhoto;
  lines: string[] | null;
}

/** What there is about a day outside of the log. Null for what cannot be looked at: it is not connected, or does not answer. */
interface Outside {
  photos: ImmichPhoto[] | null;
  /** None when the photos cannot be looked at. */
  screenshots: Screenshot[];
  events: EventDTO[] | null;
  /** Whose photos they are, by their name in Immich, and who in them is to be left out. */
  account: { name: string | null; leaveOut: string[] };
  isAway: boolean;
}

/** So many screenshots of a day are read, and so many at once. */
const MOST_READ = 60;
const READ_AT_ONCE = 6;

/** Reads what is written in the screenshots of a day, those taken closest to a note first. `written` is when there was one, in hours since that day began. */
async function readAll(photos: readonly ImmichPhoto[], day: string, written: readonly number[], wordsIn: (photoId: string) => Promise<string[]>): Promise<{ screenshots: Screenshot[]; isAway: boolean }> {
  const far = ({ takenLocal }: ImmichPhoto) => Math.min(...written.map((hour) => Math.abs(hour - hoursInto(day, takenLocal))));
  // Without a note there is nothing to hold them against.
  const its = written.length === 0 ? [] : photos.toSorted((one, other) => far(one) - far(other)).slice(0, MOST_READ);
  const lines = new Map<string, string[]>();
  const read = async ({ id }: ImmichPhoto): Promise<boolean> => {
    try {
      lines.set(id, await wordsIn(id));
      return true;
    } catch (error) {
      if (error instanceof ImmichProblem) return false;
      throw error;
    }
  };
  let isAway = false;
  for (let at = 0; at < its.length; at += READ_AT_ONCE) {
    const went = await Promise.all(its.slice(at, at + READ_AT_ONCE).map(read));
    if (went.includes(false)) isAway = true;
    // Nobody answers, and asking for the rest would only take as long again.
    if (!went.includes(true)) break;
  }
  return { screenshots: photos.map((photo) => ({ photo, lines: lines.get(photo.id) ?? null })), isAway };
}

/** Reads the photos and screenshots of a day until you went to bed, and what was in the calendar. */
async function readOutside(db: Db, connect: Connect, ownerId: string, day: string): Promise<Outside> {
  const { state, events } = await dayEvents(db, connect, ownerId, day);
  const account = await openImmich(db, connect, ownerId);
  const outside: Outside = { photos: null, screenshots: [], events: state === "off" ? null : events, account: account ?? { name: null, leaveOut: [] }, isAway: state === "problem" };
  if (!account) return outside;
  const { immich, key, userId } = account;
  if (!key) return { ...outside, isAway: true };
  try {
    const all = (await immich.photosOn(key, userId, day, addDays(day, 1), { screenshots: true })).filter(({ takenLocal }) => isThatDay(hoursInto(day, takenLocal)));
    const { screenshot = [], photo = [] } = Object.groupBy(all, ({ kind }) => (kind === "screenshot" ? kind : "photo"));
    const written = await db.select({ capturedAt: notes.capturedAt, timezone: notes.timezone }).from(notes).where(and(eq(notes.ownerId, ownerId), inArray(notes.day, [day, addDays(day, 1)]), ne(notes.status, "dismissed")));
    const { screenshots, isAway } = await readAll(screenshot, day, written.map((note) => hoursInto(day, clockAt(note))), (id) => immich.wordsIn(key, id));
    return { ...outside, photos: photo, screenshots, isAway: outside.isAway || isAway };
  } catch (error) {
    if (error instanceof ImmichProblem) return { ...outside, isAway: true };
    throw error;
  }
}

type Place = NamedThing & { data: Record<string, unknown> };
const spotOf = ({ latitude, longitude }: Record<string, unknown>) => (typeof latitude === "number" && typeof longitude === "number" ? { latitude, longitude } : null);

/** Who everyone in some photos is, by their id in Immich. */
async function facesIn(tx: DbOrTx, ownerId: string, stops: readonly Stop[], persons: readonly NamedThing[], { name, leaveOut }: Outside["account"]): Promise<Map<string, Face>> {
  const all = new Map(stops.flatMap((stop) => peopleIn(stop)).map((person) => [person.id, person]));
  const known = { tied: await knownFaces(tx, ownerId, [...all.keys()]), nobody: new Set(leaveOut), account: name, persons: [...persons] };
  const faces = new Map<string, Face>();
  for (const [id, person] of all) {
    const face = whoIs(ownerId, person, known);
    faces.set(id, face);
    // Two with the same name in Immich are one and the same.
    if (face?.is === "new") known.persons.push({ ...face.person, aliases: [], placeId: null });
  }
  return faces;
}

function momentOf({ photos, center }: Stop, day: string, places: readonly Place[], faces: ReadonlyMap<string, Face>): Moment {
  const near = center ? placesAt(center, places) : [];
  const isRoutine = (id: string | undefined) => places.find((place) => place.id === id)?.data.routine === true;
  const nearest = places.find(({ id }) => id === near[0]?.id);
  const people = peopleIn({ photos, center }).flatMap(({ id, name }) => {
    const face = faces.get(id);
    if (!face) return [];
    return [face.is === "open" ? { key: id, id: null, name, could: face.candidates.map((one) => one.id) } : { key: id, id: face.person.id, name: face.person.name, could: [] }];
  });
  return {
    from: hoursInto(day, photos[0]?.takenLocal ?? day),
    to: hoursInto(day, photos.at(-1)?.takenLocal ?? day),
    spot: center,
    town: mostCommon(photos.map(({ town }) => town?.name ?? null)),
    places: isRoutine(near[0]?.id) ? [] : near.filter(({ id }) => !isRoutine(id)).map(({ id, name }) => ({ id, name })),
    isRoutine: isRoutine(nearest?.id),
    isHome: isRoutine(nearest?.id) && (nearest?.data.category === "home" || (nearest?.data.category === undefined && /\bhome\b/i.test(nearest?.name ?? ""))),
    people,
    count: photos.length,
  };
}

/** A plan as it is now. Whom and what it names was read a moment ago, and could be gone from the log. */
const planOf = (event: EventDTO, day: string, log: ReadonlyMap<string, Place>): Plan => ({
  title: event.title,
  from: event.from === null ? null : hoursInto(day, event.from),
  to: event.to === null ? null : hoursInto(day, event.to),
  places: event.places.flatMap(({ id }) => log.get(id) ?? []).map(({ id, name, data }) => ({ id, name, spot: spotOf(data), isRoutine: data.routine === true })),
  people: event.people.flatMap(({ id }) => log.get(id) ?? []).map(({ id, name }) => ({ id, name })),
  newPlace: event.newPlace,
});

// ---------------------------------------------------------------------------
// The entries of the day
// ---------------------------------------------------------------------------

interface DayEntry {
  entry: EntryDTO;
  byAssistant: boolean;
  /** The assistant may change it. Of all others it is only good to know what they are about. */
  isOpen: boolean;
}

/** The entries of a day. What was written after midnight, before you went to bed, stands under the next day and is of this one. */
async function entriesOf(tx: DbOrTx, ownerId: string, day: string): Promise<DayEntry[]> {
  const next = addDays(day, 1);
  const rows = await tx
    .select({ row: entries, untouched: isUntouched })
    .from(entries)
    .where(and(eq(entries.ownerId, ownerId), inArray(entries.day, [day, next]), eq(entries.datePrecision, "day"), eq(entries.status, "confirmed")))
    .orderBy(asc(entries.day), asc(entries.createdAt), asc(entries.sourceId), asc(entries.id));
  const all = await hydrateEntries(tx, ownerId, rows.map(({ row }) => row));
  const its = all.filter(({ date, sources }) => {
    const hours = sources.notes.map((note) => hoursInto(date, clockAt(note)));
    const isOfTheNight = hours.length > 0 && hours.every(isAtNight);
    return isOfTheNight === (date === next);
  });
  const noteIds = its.flatMap(({ sources }) => sources.notes.map(({ id }) => id));
  // "Just my words", one that is still to be read, or one about old photos, which say all there is to say about it.
  const isLeft = or(inArray(notes.readState, ["off", "waiting"]), sql`exists (select 1 from ${photoGroups} where ${photoGroups.noteId} = ${notes.id})`);
  const left = noteIds.length === 0 ? [] : await tx.select({ id: notes.id }).from(notes).where(and(inArray(notes.id, noteIds), isLeft));
  return its.map((entry) => {
    const its = rows.find(({ row }) => row.id === entry.id);
    const { notes: behind } = entry.sources;
    return { entry, byAssistant: its?.row.clioAt !== null, isOpen: its?.untouched === true && behind.length > 0 && !behind.some(({ id }) => left.some((one) => one.id === id)) };
  });
}

/** What each note of an entry says, as far as that is in the entry, with when and where it was written, and the photos on it. */
function notesOf({ entry, byAssistant }: DayEntry, day: string, free: readonly Free[]): Told["notes"] {
  const pieces = saidIn({ entry, byAssistant }).flatMap((text) => text.split(/\n\s*\n/));
  if (entry.sources.notes.length === 0) return [{ words: pieces.join("\n\n"), hour: null, spot: null }];
  const written = entry.sources.notes.map(({ text, media }) => [text, ...media.map(({ transcript }) => transcript)].join("\n\n"));
  // What none of them says is yours all the same.
  const noteOf = pieces.map((piece) => Math.max(0, written.findIndex((words) => words.includes(piece))));
  return entry.sources.notes.map((note, at) => {
    const hour = hoursInto(day, clockAt(note));
    const isThen = hour >= 0 && hour < 24 + NIGHT_ENDS;
    return {
      words: pieces.filter((_, index) => noteOf[index] === at).join("\n\n"),
      hour: isThen ? hour : null,
      spot: isThen && note.location ? { latitude: note.location.lat, longitude: note.location.lng } : null,
      photos: free.flatMap(({ onNote }, which) => (onNote === note.id ? [which] : [])),
    };
  });
}

/** Which photos and events other entries have, whatever day those are on. */
async function takenBy(tx: DbOrTx, ownerId: string, open: readonly string[], photoIds: readonly string[], eventIds: readonly string[]): Promise<Set<string>> {
  const isOther = and(eq(entries.ownerId, ownerId), open.length > 0 ? notInArray(entries.id, [...open]) : undefined);
  const photos = photoIds.length === 0 ? [] : await tx.select({ id: entryPhotos.immichId }).from(entryPhotos).innerJoin(entries, eq(entries.id, entryPhotos.entryId)).where(and(isOther, inArray(entryPhotos.immichId, [...photoIds])));
  const events = eventIds.length === 0 ? [] : await tx.select({ id: entryEvents.eventId }).from(entryEvents).innerJoin(entries, eq(entries.id, entryEvents.entryId)).where(and(isOther, inArray(entryEvents.eventId, [...eventIds])));
  return new Set([...photos, ...events].map(({ id }) => id));
}

// ---------------------------------------------------------------------------
// What was asked
// ---------------------------------------------------------------------------

type Question = typeof asked.$inferSelect;
const isYes = ({ state, answer }: Question) => state === "answered" && answer === "yes";
/** One you did not want to answer is not asked again either. */
const isNo = ({ state, answer }: Question) => state === "skipped" || (state === "answered" && answer !== "yes");
const isSameSubject = (one: AskedAbout, other: AskedAbout) => (one.event ? one.event.id === other.event?.id : (one.photos ?? []).some(({ id }) => other.photos?.some((photo) => photo.id === id)));

const isOfAScreen = ({ about }: { about: AskedAbout }) => about.photos?.some(({ kind }) => kind === "screenshot") === true;

/** What there is to ask about the photos or plans of an entry, if anything, with what is asked about them already. */
interface ToAsk {
  noteId: string;
  doubt: Doubt | null;
  open: readonly Question[];
}

/**
 * Keeps the one question there is about the photos or plans of each entry, in
 * place of those that came up before, for as many as there is room for. Says
 * how many more there are now.
 */
async function keepAsking(tx: DbOrTx, ownerId: string, all: readonly ToAsk[], room: number): Promise<number> {
  const its = all.flatMap(({ noteId, doubt, open }) => (doubt ? [{ noteId, doubt, open, same: open.find(({ kind, about }) => kind === doubt.kind && isSameSubject(about, doubt.about)) }] : []));
  // Photos and plans say who was there and where. Screenshots do not, so they get the room that is left. What is asked already comes before what is new.
  const inTurn = its.toSorted((one, other) => Number(isOfAScreen(one.doubt)) - Number(isOfAScreen(other.doubt)) || Number(!one.same) - Number(!other.same)).slice(0, Math.max(0, room));
  const needless = all.flatMap(({ open }) => open).filter((one) => !inTurn.some(({ same }) => same === one));
  if (needless.length > 0) await tx.delete(asked).where(inArray(asked.id, needless.map(({ id }) => id)));
  for (const { doubt, same } of inTurn) if (same) await tx.update(asked).set({ text: doubt.text, about: doubt.about }).where(eq(asked.id, same.id));
  const fresh = inTurn.filter(({ same }) => !same);
  // Before who it was with and where: they may say so.
  if (fresh.length > 0) await tx.insert(asked).values(fresh.map(({ noteId, doubt }) => ({ ...doubt, ownerId, noteId, position: -1 })));
  // One in place of another is nothing more to answer.
  return fresh.filter(({ open }) => open.length === 0).length;
}

/** Asks who people in the photos of an entry are, each of them once, whatever became of the question. */
async function askWhoTheyAre(tx: DbOrTx, ownerId: string, noteId: string, entryId: string, people: Found["faces"], faces: ReadonlyMap<string, Face>, photos: readonly ImmichPhoto[]): Promise<number> {
  if (people.length === 0) return 0;
  const before = await tx.select({ state: asked.state, immichId: sql<string>`${asked.about} -> 'face' ->> 'immichId'` }).from(asked).where(and(eq(asked.ownerId, ownerId), eq(asked.kind, "face")));
  const room = MOST_ASKED - before.filter(({ state }) => state === "open").length;
  const doubts = people.flatMap(({ key, name }) => {
    const face = faces.get(key);
    if (face?.is !== "open" || before.some(({ immichId }) => immichId === key)) return [];
    return [askFace(entryId, { immichId: key, name }, face.candidates, photos.filter((photo) => photo.people.some(({ id }) => id === key)).map(refOf))];
  });
  const fresh = doubts.slice(0, Math.max(0, room));
  if (fresh.length > 0) await tx.insert(asked).values(fresh.map((doubt, position) => ({ ...doubt, ownerId, noteId, position })));
  return fresh.length;
}

// ---------------------------------------------------------------------------
// Putting it on the entries
// ---------------------------------------------------------------------------

const refOf = ({ id, kind, takenAt, latitude, longitude }: PhotoRef): PhotoRef => ({ id, kind, takenAt, latitude, longitude });
const eventRefOf = ({ id, title, startsAt }: EventRef): EventRef => ({ id, title, startsAt });

/** What was found as links, with what of that is new to the log. A place whose name could be several is left out. */
function asLinks(found: readonly FoundLink[], noteId: string, log: ReadonlyMap<string, Place>): { links: Save["links"]; newThings: NewThing[] } {
  const newThings: NewThing[] = [];
  const links = found.flatMap(({ role, id, name, medium, from }): Save["links"] => {
    const [same, another] = id === null ? sameNameThings([...log.values()], { kind: "place", name, placeId: null }) : [];
    if (another) return [];
    const fresh = freshThing(noteId, { kind: role === "at" ? "place" : "person", name, placeId: null, sameNameOk: true });
    const thingId = id ?? same?.id ?? fresh.id;
    if (!log.has(thingId)) newThings.push({ ...fresh, id: thingId });
    return [{ role, thingId, detail: { ...(medium ? { medium } : {}), from } }];
  });
  return { links, newThings };
}

const inWords = (links: Save["links"]) => links.map(({ role, thingId, detail }) => [role, thingId, ...Object.entries(detail).sort().flat()].join(" ")).sort().join("\n");
const idsOf = (all: readonly { id: string }[]) => all.map(({ id }) => id).sort().join(" ");

/** Whether an entry says all of that already. */
const saysThat = ({ links, sources }: EntryDTO, save: Save) =>
  inWords(links.map(({ role, detail, thing }) => ({ role, detail, thingId: thing.id }))) === inWords(save.links) && (!save.photos || idsOf(sources.photos) === idsOf(save.photos)) && (!save.events || idsOf(sources.events) === idsOf(save.events));

export interface LookedAround {
  /** Entries that got something from photos or the calendar, or lost what they had from there. */
  changed: number;
  /** New questions. */
  asked: number;
  /** Photos or a calendar could not be read just now. What entries have from there stays as it is. */
  isAway: boolean;
}

const HOUR_MS = 3_600_000;
/** After a look that could not see everything, the next one: in an hour, then twice as long each time, but never more than a day. */
const nextLook = (tries: number, now: Date): Date => new Date(now.getTime() + Math.min(24, 2 ** Math.min(tries, 5)) * HOUR_MS);

/**
 * Keeps how a look went. Only one that saw everything counts as one: otherwise a day would never
 * get what an evening without Immich or the calendar kept from it, however soon they are back.
 */
async function keepLook(db: Db, ownerId: string, day: string, isAway: boolean, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    const [before] = await tx.select({ tries: days.lookTries }).from(days).where(and(eq(days.ownerId, ownerId), eq(days.day, day))).for("update");
    const tries = before?.tries ?? 0;
    const look = isAway ? { lookTries: tries + 1, lookNextAt: nextLook(tries, now) } : { lookedAroundAt: sql`clock_timestamp()`, lookTries: 0, lookNextAt: null };
    await tx
      .insert(days)
      .values({ ownerId, day, ...look })
      // Not something you did to the day, so an import of it can still be undone.
      .onConflictDoUpdate({ target: [days.ownerId, days.day], set: { ...look, updatedAt: sql`${days.updatedAt}` } });
  });
}

/** Holds the photos and the calendar of a day against its entries. Doing it again changes nothing, unless there is something new. */
export async function lookAround(db: Db, connect: Connect, ownerId: string, day: string, now: Date = new Date()): Promise<LookedAround> {
  const went = await lookAtBoth(db, connect, ownerId, day, now);
  await keepLook(db, ownerId, day, went.isAway, now);
  return went;
}

async function lookAtBoth(db: Db, connect: Connect, ownerId: string, day: string, now: Date): Promise<LookedAround> {
  const went = await lookAt(db, connect, ownerId, day, now);
  // What was written after midnight is about the day before, which comes up by itself only when it has notes of its own.
  const written = await db.select({ capturedAt: notes.capturedAt, timezone: notes.timezone }).from(notes).where(and(eq(notes.ownerId, ownerId), eq(notes.day, day), ne(notes.status, "dismissed")));
  if (!written.some((note) => isAtNight(hoursInto(day, clockAt(note))))) return went;
  const before = addDays(day, -1);
  const [its] = await db.select({ at: days.goneOverAt }).from(days).where(and(eq(days.ownerId, ownerId), eq(days.day, before)));
  if (its?.at) return went;
  const more = await lookAt(db, connect, ownerId, before, now);
  return { changed: went.changed + more.changed, asked: went.asked + more.asked, isAway: went.isAway || more.isAway };
}

async function lookAt(db: Db, connect: Connect, ownerId: string, day: string, now: Date): Promise<LookedAround> {
  const { photos, screenshots, events, account, isAway } = await readOutside(db, connect, ownerId, day);
  const stops = groupStops((photos ?? []).filter(({ isFromCamera }) => isFromCamera), BREAK_MS);

  return db.transaction(async (tx) => {
    // The notes first, like everything else that changes their entries.
    await tx.select({ id: notes.id }).from(notes).where(and(eq(notes.ownerId, ownerId), inArray(notes.day, [day, addDays(day, 1)]))).orderBy(asc(notes.id)).for("update");
    const all = await entriesOf(tx, ownerId, day);
    const named: Place[] = await tx
      .select({ id: things.id, kind: things.kind, name: things.name, aliases: things.aliases, placeId: things.placeId, data: things.data })
      .from(things)
      .where(and(eq(things.ownerId, ownerId), inArray(things.kind, ["person", "place"]), isNoStar))
      .orderBy(asc(things.name), asc(things.id));
    const log = new Map(named.map((thing) => [thing.id, thing]));
    const places = named.filter(({ kind }) => kind === "place");

    const noteIds = all.flatMap(({ entry }) => entry.sources.notes.map(({ id }) => id));
    const questions = noteIds.length === 0 ? [] : await tx.select().from(asked).where(and(eq(asked.ownerId, ownerId), inArray(asked.noteId, noteIds))).orderBy(asc(asked.position), asc(asked.createdAt), asc(asked.id));
    const askedAbout = (entry: EntryDTO, kind: Question["kind"]) =>
      questions.filter((one) => one.kind === kind && (one.entryId === null ? entry.sources.notes.some(({ id }) => id === one.noteId) : one.entryId === entry.id));

    /** Whoever is on an entry only because the assistant took a name for theirs. That is nothing you said, and the photos may know better. */
    const guessesOn = ({ sources }: EntryDTO) => questions.flatMap(({ kind, state, noteId, about: { guess, fresh } }) => (kind === "which" && state === "open" && guess && !fresh && sources.notes.some(({ id }) => id === noteId) ? [guess] : []));

    // What other entries have is theirs, and so is a plan that you said an entry is.
    const pictured = screenshots.map(({ photo }) => photo);
    const onOffer = [...stops.flatMap((stop) => stop.photos), ...pictured].map(({ id }) => id);
    const taken = await takenBy(tx, ownerId, all.flatMap(({ entry, isOpen }) => (isOpen ? [entry.id] : [])), onOffer, (events ?? []).map(({ id }) => id));
    for (const question of questions) if (question.kind === "event" && isYes(question) && question.about.event) taken.add(question.about.event.id);
    // Those on a note of the day are of that one, whoever has the others from there.
    const inImmich = [...(photos ?? []), ...pictured];
    const noted = (await onNotes(tx, ownerId, inImmich)).filter(({ noteId }) => noteIds.includes(noteId));
    const isNoted = new Set(noted.map(({ photoId }) => photoId));
    const free = apart(stops, noted).filter(({ photos, onNote }) => onNote !== null || !photos.some(({ id }) => taken.has(id)));
    const planned = (events ?? []).filter(({ id }) => !taken.has(id));
    const shots = screenshots.filter(({ photo: { id } }) => !taken.has(id) && !isNoted.has(id));
    const faces = await facesIn(tx, ownerId, free, named.filter(({ kind }) => kind === "person"), account);
    const moments = free.map((stop) => momentOf(stop, day, places, faces));

    /** What an entry has that is not there to be looked at any more, or not just now. A photo still says who was there. A screenshot never did, so one that was deleted leaves nothing behind. */
    const goneFrom = ({ sources }: EntryDTO) => ({
      photos: sources.photos.filter(({ id, kind }) => !photos || (kind !== "screenshot" && !inImmich.some((photo) => photo.id === id))),
      events: sources.events.filter(({ id }) => !events?.some((event) => event.id === id)),
    });
    /** Whether Immich had a photo of that day that is on one of its notes, and does not have it any more. */
    const hasGone = ({ sources }: EntryDTO) =>
      sources.notes.some(({ media, timezone }) => media.some(({ id, takenAt }) => takenAt !== null && isThatDay(hoursInto(day, clockAt({ capturedAt: takenAt, timezone }))) && !noted.some(({ mediaId }) => mediaId === id)));
    /** Its links without what is worked out anew. As long as it has photos that are gone, who was in them stays. */
    const linksOf = (entry: EntryDTO): EntryLinkDTO[] => {
      const gone = goneFrom(entry);
      const stays: Record<LinkSource, boolean> = { photos: !photos || gone.photos.length > 0 || hasGone(entry), calendar: !events || gone.events.length > 0 };
      return entry.links.filter(({ detail }) => !detail.from || stays[detail.from]);
    };
    const isAskedIn = (question: Question, id: string) => question.about.photos?.some((photo) => photo.id === id) === true;
    const photosAskedIn = (question: Question) => free.flatMap((stop, at) => (stop.photos.some(({ id }) => isAskedIn(question, id)) ? [at] : []));
    const shotsAskedIn = (question: Question) => shots.flatMap(({ photo }, at) => (isAskedIn(question, photo.id) ? [at] : []));

    // One you made yourself without a word is about what it has, and nothing else.
    const its = all.filter(({ entry, isOpen }) => isOpen || entry.title !== null || entry.body !== null);
    const found = whatElse(
      its.map((one): Told => {
        const aboutPhotos = askedAbout(one.entry, "photos");
        const notPlanned = askedAbout(one.entry, "event").filter(isNo).map(({ about }) => about.event?.id);
        return {
          notes: notesOf(one, day, free),
          // Whoever only comes up in it was not there, and says nothing about its photos.
          links: linksOf(one.entry).filter(({ role, thing }) => role !== "mentioned" && !(role === "with" && guessesOn(one.entry).includes(thing.id))).map(({ role, detail, thing }) => {
            const data = log.get(thing.id)?.data ?? {};
            return { role, id: thing.id, name: thing.name, medium: detail.medium, isTown: data.category === "city", spot: spotOf(data) };
          }),
          open: askedAbout(one.entry, "which").flatMap(({ state, choices, about: { link, wish, item, guess, fresh } }): Told["open"] => {
            if (state !== "open" || !link || wish || item || fresh || (guess && link.role !== "with") || (link.kind !== "person" && link.kind !== "place")) return [];
            return [{ key: link.name, kind: link.kind, could: choices.map(({ value }) => value).filter((value) => value !== "new" && value !== LEFT_OUT), medium: link.detail.medium ?? "unknown" }];
          }),
          its: aboutPhotos.filter(isYes).flatMap(photosAskedIn),
          notIts: aboutPhotos.filter(isNo).flatMap(photosAskedIn),
          notPlans: planned.flatMap(({ id }, at) => (notPlanned.includes(id) ? [at] : [])),
        };
      }),
      moments,
      planned.map((event) => planOf(event, day, log)),
      places.filter(({ data }) => data.routine === true).flatMap(({ data }) => spotOf(data) ?? []),
    );

    const onScreen = whichShots(
      its.map((one, at) => {
        const aboutPhotos = askedAbout(one.entry, "photos");
        const namesOf = ({ thing }: EntryLinkDTO) => [thing.name, ...(log.get(thing.id)?.aliases ?? [])];
        const has = new Set(one.entry.sources.photos.map(({ id }) => id));
        return {
          notes: notesOf(one, day, []),
          // Whoever its photos show is on it in a moment.
          people: [...one.entry.links.filter(({ thing }) => thing.kind === "person").map(namesOf), ...(found[at]?.links ?? []).flatMap(({ role, id, name }) => (role === "with" ? [[name, ...((id && log.get(id)?.aliases) || [])]] : []))],
          things: one.entry.links.flatMap((link) => {
            const { kind, id } = link.thing;
            const sort: SortOfThing | null = kind === "person" ? null : kind === "place" && log.get(id)?.data.category === "city" ? "town" : kind;
            return sort ? [{ names: namesOf(link), sort }] : [];
          }),
          its: aboutPhotos.filter(isYes).flatMap(shotsAskedIn),
          notIts: aboutPhotos.filter(isNo).flatMap(shotsAskedIn),
          has: shots.flatMap(({ photo }, shot) => (has.has(photo.id) ? [shot] : [])),
          asked: aboutPhotos.filter(({ state }) => state === "open").flatMap(shotsAskedIn),
        };
      }),
      shots.map(({ photo, lines }): Shot => ({ hour: hoursInto(day, photo.takenLocal), lines, app: photo.app })),
      day,
    );
    const shotsIn = (which: readonly number[]) => which.flatMap((at) => shots[at]?.photo ?? []);

    const went: LookedAround = { changed: 0, asked: 0, isAway };
    const isRecent = day > addDays(now.toISOString().slice(0, 10), -RECENT_DAYS);
    /** The open questions about an entry's photos and plans, but none about what cannot be looked at just now: they stay as they are. */
    const openAbout = (entry: EntryDTO) => [...askedAbout(entry, "photos"), ...askedAbout(entry, "event")].filter(({ state, kind }) => state === "open" && (kind === "event" ? events : photos) !== null);
    /** What to ask, once everything is where it belongs. */
    const toAsk: (() => ToAsk)[] = [];
    for (const [at, { entry, isOpen }] of its.entries()) {
      const [note] = entry.sources.notes;
      const got = found[at];
      if (!isOpen && note) {
        // What you gave to an entry yourself is not to be asked about any more.
        const isSettled = ({ about }: Question) => about.photos !== undefined && about.photos.length > 0 && about.photos.every(({ id }) => taken.has(id));
        const its = openAbout(entry).filter(isSettled);
        if (its.length > 0) toAsk.push(() => ({ noteId: note.id, doubt: null, open: its }));
      }
      if (!isOpen || !note || !got) continue;
      // You were asked who it was with, and there was nobody to name.
      const isAlone = askedAbout(entry, "who").some(({ state, answer }) => state === "answered" && saidNobody(answer));
      const wanted = (links: readonly FoundLink[]) => asLinks(links.filter(({ role }) => role === "at" || !isAlone), note.id, log);
      const photosIn = (which: readonly number[]) => which.flatMap((moment) => free[moment]?.photos ?? []);

      for (const { key, id } of got.named) {
        const question = askedAbout(entry, "which").find(({ state, about }) => state === "open" && about.link?.name === key);
        if (question) await settleByDay(tx, ownerId, question, id);
      }

      const { links, newThings } = wanted(got.links);
      const gone = goneFrom(entry);
      const kept = askedAbout(entry, "event").filter(isYes).flatMap(({ about }) => about.event ?? []);
      let isNew = got.named.length > 0;
      await changeEntry(tx, ownerId, entry.id, (save, asIs) => {
        const own = linksOf(asIs).map(({ role, detail, thing }) => ({ role, detail, thingId: thing.id }));
        for (const link of links) {
          const there = own.find(({ role, thingId }) => role === link.role && thingId === link.thingId);
          // You named them. How you were with them is all there is to add.
          if (!there) own.push(link);
          else if (link.detail.medium) there.detail = { ...there.detail, medium: link.detail.medium };
        }
        save.links = once(own).slice(0, 60);
        save.newThings = newThings.filter(({ id }) => save.links.some(({ thingId }) => thingId === id));
        if (photos) save.photos = [...gone.photos, ...[...photosIn(got.moments).filter(({ id }) => !isNoted.has(id)), ...shotsIn(onScreen[at]?.its ?? [])].map(refOf)].slice(0, 500);
        if (events) save.events = [...new Map([...gone.events, ...kept, ...got.plans.flatMap((plan) => planned[plan] ?? []).map(eventRefOf)].map((event) => [event.id, event])).values()].slice(0, 60);
        if (saysThat(asIs, save)) return false;
        isNew = true;
      });
      for (const { id, kind, name } of newThings) log.set(id, { id, kind, name, aliases: [], placeId: null, data: {} });
      if (isNew) {
        went.changed += 1;
        for (const { role, thingId } of links) if (role === "at") await dishesTo(tx, ownerId, entry.id, thingId);
        await dropSettled(tx, ownerId, entry.id);
        // Whoever was in the log only because of a photo on this one went with it. The entry that has it now brings them back.
        const had = entry.links.map(({ thing }) => thing.id);
        const left = had.length === 0 ? [] : await tx.select({ id: things.id }).from(things).where(and(eq(things.ownerId, ownerId), inArray(things.id, had)));
        for (const id of had) if (!left.some((thing) => thing.id === id)) log.delete(id);
      }
      // A photo on its note says where a place is, even when that changes nothing about the entry.
      for (const { place, moments: there } of got.spots) await learnWhere(tx, [place], photosIn(there));

      toAsk.push(() => {
        const maybe = shotsIn(onScreen[at]?.ask ?? []);
        const aboutScreen = maybe.length > 0 ? askScreenshots(entry.id, maybe.map(refOf), spanOf(maybe, day)) : null;
        // One at a time. The other comes up when this one is answered.
        const doubt = isRecent ? ((got.ask && doubtOf(entry.id, got.ask, wanted(got.ask.links), moments, photosIn, planned)) ?? aboutScreen) : null;
        return { noteId: note.id, doubt, open: openAbout(entry) };
      });
      if (!isAlone) went.asked += await askWhoTheyAre(tx, ownerId, note.id, entry.id, got.faces, faces, photosIn(got.moments));
    }
    const asks = toAsk.map((ask) => ask());
    const others = questions.filter((one) => one.state === "open" && (one.kind === "photos" || one.kind === "event") && !asks.some(({ open }) => open.includes(one)));
    went.asked += await keepAsking(tx, ownerId, asks, MOST_ASKED - others.length);
    return went;
  });
}

/** When the first and the last of some photos were taken, in hours since a day began. */
function spanOf(photos: readonly ImmichPhoto[], day: string): { from: number; to: number } {
  const hours = photos.map(({ takenLocal }) => hoursInto(day, takenLocal));
  return { from: Math.min(...hours), to: Math.max(...hours) };
}

/** What to ask about photos or a plan that may be of an entry, with what a yes puts on it. That is as good as said by you. */
function doubtOf(entryId: string, ask: NonNullable<Found["ask"]>, { links, newThings }: ReturnType<typeof asLinks>, moments: readonly Moment[], photosIn: (which: readonly number[]) => ImmichPhoto[], planned: readonly EventDTO[]): Doubt | null {
  const adds: AskedAbout["adds"] = {
    links: links.map(({ role, thingId, detail: { from, ...detail } }) => ({ role, thingId, detail })),
    newThings: newThings.map(({ id, kind, name }) => ({ id, kind, name })),
  };
  const where = ask.links.find(({ role }) => role === "at")?.name ?? null;
  if ("plan" in ask) {
    const event = planned[ask.plan];
    return event ? askEvent(entryId, eventRefOf(event), where, adds) : null;
  }
  const its = ask.moments.flatMap((at) => moments[at] ?? []);
  const who = [...new Set(its.flatMap(({ people }) => people.map(({ name }) => name)))];
  const [from, to] = [Math.min(...its.map((moment) => moment.from)), Math.max(...its.map((moment) => moment.to))];
  return askPhotos(entryId, photosIn(ask.moments).map(refOf).slice(0, 500), { from, to, who, where }, { adds, ...(ask.spot ? { spot: ask.spot } : {}) });
}
