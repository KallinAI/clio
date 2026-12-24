import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Moment, type Plan, type Told, whatElse } from "../src/assist/signals.ts";
import type { Point } from "../src/connect/stops.ts";
import { type Named, namedIn } from "../src/connect/named.ts";

/**
 * Which photos and plans of a day an entry is about, by rules alone. What is right for each of these made-up
 * days was written down before there was a rule.
 */

/** So many metres north and east of a corner in Chicago. */
const spot = (north: number, east = 0): Point => ({ latitude: 41.9 + north / 111_195, longitude: -87.65 + east / 82_800 });
const SPOTS: Record<string, Point> = {
  joes: spot(0),
  nearjoes: spot(600),
  // Next door to each other.
  blue: spot(3000),
  owl: spot(3060),
  home: spot(-4000),
  work: spot(-6000, 2000),
  zoo: spot(5000, 1000),
  kasama: spot(1500, -2500),
  lake: spot(2000, 3500),
  bar: spot(-1500, -1500),
  church: spot(-3000, 1500),
  milw1: { latitude: 43.04, longitude: -87.9 },
  milw2: { latitude: 43.06, longitude: -87.88 },
  york: { latitude: 40.75, longitude: -73.98 },
};
const MILWAUKEE = { latitude: 43.038, longitude: -87.907 };
const CHICAGO = { latitude: 41.85, longitude: -87.651 };

const person = (name: string): Named => ({ id: name, kind: "person", name, aliases: [], placeId: null, data: {} });
const place = (name: string, at?: Point, data: Record<string, unknown> = {}): Named => ({ id: name, kind: "place", name, aliases: [], placeId: null, data: { ...(at ? { ...at } : {}), ...data } });
const LOG: Named[] = [
  ...["Grandma", "Mom", "Dad", "Dana Whitfield", "Lena Fischer", "Omar Haddad", "Priya Nair", "Theo", "Mia", "Sam Okafor", "Sam Reyes"].map(person),
  place("Joe's Diner", SPOTS.joes),
  place("The Blue Door", SPOTS.blue),
  place("Little Owl", SPOTS.owl),
  place("Lincoln Park Zoo", SPOTS.zoo),
  place("Home", SPOTS.home, { routine: true }),
  place("Work", SPOTS.work, { routine: true }),
  place("Kasama"),
  place("The Violet Hour"),
  place("Museum of Science"),
  place("Milwaukee", MILWAUKEE, { category: "city" }),
  place("Chicago", CHICAGO, { category: "city" }),
  // Nobody has said where that is on the map.
  place("NYC", undefined, { category: "city" }),
];
/** By a name or the beginning of one. */
const find = (name: string, kind: "person" | "place"): Named => {
  const [its, another] = LOG.filter((thing) => thing.kind === kind && (thing.name === name || thing.name.startsWith(`${name} `)));
  if (!its || another) throw new Error(`There is no one ${kind} called ${name}`);
  return its;
};

const hourOf = (clock: string) => {
  const [hour = 0, minute = 0] = clock.split(":").map(Number);
  return hour + minute / 60;
};
const clockOf = (hour: number) => `${String(Math.floor(hour)).padStart(2, "0")}:${String(Math.round((hour % 1) * 60)).padStart(2, "0")}`;

/** "with Dana", "with Mom call", "with Sam?" when it could be any of them, "at Joe's Diner", "ate tacos", "mentioned Omar". */
function linkOf(text: string): { link: Told["links"][number] } | { open: Told["open"][number] } {
  const [role = "", ...rest] = text.split(" ");
  const last = rest.at(-1) ?? "";
  const medium = ["call", "message", "video", "unknown"].includes(last) ? (rest.pop() as "call") : "in_person";
  const name = rest.join(" ");
  if (name.endsWith("?")) return { open: { key: name.slice(0, -1), kind: "person", could: LOG.filter((thing) => thing.name.startsWith(name.slice(0, -1))).map(({ id }) => id) } };
  if (role === "with" || role === "mentioned") return { link: { role, id: find(name, "person").id, name: find(name, "person").name, ...(role === "with" ? { medium } : {}) } };
  if (role === "at") {
    const { id, name: called, data } = find(name, "place");
    return { link: { role, id, name: called, spot: typeof data.latitude === "number" ? { latitude: data.latitude, longitude: Number(data.longitude) } : null, isTown: data.category === "city" } };
  }
  return { link: { role: role as "ate", id: name, name } };
}

/**
 * "22:00 @joes Dinner at Joe's | at Joe's Diner": when and where it was written, its words, and what they were read as.
 * "-" for one that was written on a later day, and "++" between two notes that are one entry. "22:00 +19:20 Dinner" has
 * the photo on it that is "+19:20" among those of the day.
 */
function toldOf(line: string, photos: readonly string[] = []): Told {
  const [said = "", links = ""] = line.split(/ ?\| /);
  const its = links === "" ? [] : links.split(", ").map(linkOf);
  return {
    notes: said.split(" ++ ").map((note) => {
      const [, clock = "", where, own = "", words = ""] = /^(\S+)(?: @(\w+))?((?: \+\d+:\d\d)*)(?: (.*))?$/.exec(note) ?? [];
      const its = own.split(" ").filter(Boolean).map((time) => photos.findIndex((photo) => photo.startsWith(`${time} `)));
      if (its.includes(-1)) throw new Error(`A photo of ${line} is not among those of the day`);
      return { words, hour: clock === "-" ? null : hourOf(clock), spot: where ? (SPOTS[where] ?? null) : null, photos: its };
    }),
    links: its.flatMap((one) => ("link" in one ? [one.link] : [])),
    open: its.flatMap((one) => ("open" in one ? [one.open] : [])),
  };
}

/** Somebody in a photo: "Lena", "new Rosa" who is nobody in the log, or "Sam?" who could be any of them. */
function shownAs(name: string): Moment["people"][number] {
  if (name.startsWith("new ")) return { key: name, id: null, name: name.slice(4), could: [] };
  const called = name.replace("?", "");
  if (called !== name) return { key: name, id: null, name: called, could: LOG.filter((thing) => thing.kind === "person" && thing.name.startsWith(called)).map(({ id }) => id) };
  const { id, name: full } = find(name, "person");
  return { key: name, id, name: full, could: [] };
}

/** "19:05-20:10 joes Grandma, Lena": when and where they were taken, and who is in them. "+19:20 joes Grandma" for one that is on a note. */
function momentOf(line: string): Moment {
  const [, from = "", to = from, where = "", names = ""] = /^\+?(\d+:\d\d)(?:-(\d+:\d\d))? (\w+)(?: (.*))?$/.exec(line) ?? [];
  const at = SPOTS[where] ?? null;
  const near = LOG.filter(({ data }) => at && data.category !== "city" && typeof data.latitude === "number" && Math.abs(data.latitude - at.latitude) < 0.0014 && Math.abs(Number(data.longitude) - at.longitude) < 0.0018);
  const isRoutine = near.some(({ data }) => data.routine === true);
  return {
    from: hourOf(from),
    to: hourOf(to),
    spot: at,
    town: where.startsWith("milw") ? "Milwaukee" : where === "york" ? "New York" : at ? "Chicago" : null,
    places: isRoutine ? [] : near.map(({ id, name }) => ({ id, name })),
    isRoutine,
    isHome: near.some(({ name }) => name === "Home"),
    people: names === "" ? [] : names.split(", ").map(shownAs),
    count: line.startsWith("+") ? 1 : 5,
  };
}

/** "18:00-20:00 Dinner with Grandma | Joe's Diner, 5 Elm St, Chicago | Omar Haddad": when, what, where and who else was invited. "all day" for one without a time. */
function planOf(line: string): Plan {
  const [, when = "", rest = ""] = /^(all day|\S+) (.*)$/.exec(line) ?? [];
  const [title = "", location = "", others = ""] = rest.split(" | ");
  const [from, to] = when === "all day" ? [null, null] : when.split("-").map(hourOf);
  const named = namedIn({ title, location: location || null, others: others === "" ? [] : others.split(", ") }, LOG);
  return { title, from: from ?? null, to: to ?? null, ...named, places: named.places.map(({ id, name }) => ({ id, name, isRoutine: LOG.find((thing) => thing.id === id)?.data.routine === true, spot: SPOTS[Object.keys(SPOTS).find((key) => LOG.find((thing) => thing.id === id)?.data.latitude === SPOTS[key]?.latitude) ?? ""] ?? null })) };
}

interface Day {
  told: string[];
  photos?: string[];
  planned?: string[];
  /** What is right for each of them, in order. */
  right: string[];
  /** What the rules say instead, where less than that is accepted. */
  now?: string[];
}

const HOMES = [SPOTS.home, SPOTS.work].filter((one) => one !== undefined);

/** What came of each entry: "with Grandma (photos)", "photos 19:05", "ask photos 19:05", "ask Dinner with Grandma", "Sam is Sam Reyes". */
function read({ told, photos = [], planned = [] }: Day): string[] {
  const [moments, plans] = [photos.map(momentOf), planned.map(planOf)];
  return whatElse(told.map((line) => toldOf(line, photos)), moments, plans, HOMES).map(({ links, moments: its, plans: kept, named, faces, ask }) =>
    [
      ...named.map(({ key, id }) => `${key} is ${id}`),
      ...links.map(({ role, name, id, medium, from }) => `${role} ${name}${id === null ? " new" : ""}${medium && medium !== "in_person" ? ` ${medium}` : ""} (${from})`),
      ...(its.length > 0 ? [`photos ${its.map((at) => clockOf(moments[at]?.from ?? 0)).join(" ")}`] : []),
      ...(kept.length > 0 ? [`plan ${kept.map((at) => plans[at]?.title).join(" & ")}`] : []),
      ...faces.map(({ name }) => `who is ${name}`),
      ...(ask === null ? [] : "moments" in ask ? [`ask photos ${ask.moments.map((at) => clockOf(moments[at]?.from ?? 0)).join(" ")}`] : [`ask ${plans[ask.plan]?.title}`]),
    ].join("; "),
  );
}

const GRANDMA_AT_JOES = "18:00-20:00 Dinner with Grandma | Joe's Diner, 5 Elm St, Chicago";

const FROM_PHOTOS: Record<string, Day> = {
  "a dinner told later that evening": { told: ["22:00 Dinner was great"], photos: ["19:05-20:10 lake Grandma"], right: ["with Grandma (photos); photos 19:05"] },
  "a dinner at a place in the log": { told: ["22:00 Dinner was great"], photos: ["19:05-20:10 joes Grandma"], right: ["at Joe's Diner (photos); with Grandma (photos); photos 19:05"] },
  "a dinner at the place that was said": { told: ["22:00 Dinner at Joe's was great | at Joe's Diner"], photos: ["19:05-20:10 joes Grandma"], right: ["with Grandma (photos); photos 19:05"] },
  "told while it was going on": { told: ["19:40 Best tacos ever | ate tacos"], photos: ["19:05-20:10 lake Dana"], right: ["with Dana Whitfield (photos); photos 19:05"] },
  "written right there": { told: ["15:10 @lake Walked along the water with Theo | with Theo"], photos: ["14:50-15:05 lake Theo, Mia"], right: ["with Mia (photos); photos 14:50"] },
  "somebody was there besides the one who was named": { told: ["22:00 Dinner with Dana | with Dana"], photos: ["19:05-20:10 lake Dana, Lena"], right: ["with Lena Fischer (photos); photos 19:05"] },
  "a place that is not on the map yet, told while there": { told: ["19:40 Dinner at Kasama | at Kasama"], photos: ["19:05-20:10 kasama Dana"], right: ["with Dana Whitfield (photos); photos 19:05"] },
  "a place that is not on the map yet, told right after": { told: ["14:10 Kasama finally!! | at Kasama"], photos: ["12:40-13:50 kasama Dana, Lena"], right: ["with Dana Whitfield (photos); with Lena Fischer (photos); photos 12:40"] },
  "a birthday party": { told: ["16:00 Theo's birthday party! | with Theo"], photos: ["14:00-15:45 lake Theo, Mia, Dana"], right: ["with Mia (photos); with Dana Whitfield (photos); photos 14:00"] },
  "the zoo with the kids": { told: ["11:20 Zoo with the kids"], photos: ["10:20-11:50 zoo Theo, Mia"], right: ["at Lincoln Park Zoo (photos); with Theo (photos); with Mia (photos); photos 10:20"] },
  "a museum, told in the afternoon": { told: ["15:30 Museum of Science with the kids was a hit | at Museum of Science"], photos: ["11:00-14:50 lake Theo, Mia"], right: ["with Theo (photos); with Mia (photos); photos 11:00"] },
  "three meals told in one go at night": {
    told: ["22:00 Breakfast with Mom | with Mom", "22:00 Lunch was so-so", "22:00 Dinner at Joe's | at Joe's Diner"],
    photos: ["08:30-08:50 home Mom", "12:30-12:40 lake Omar", "19:00-20:00 joes Grandma"],
    right: ["photos 08:30", "with Omar Haddad (photos); photos 12:30", "with Grandma (photos); photos 19:00"],
  },
  "nobody in the photos": { told: ["22:00 Dinner at Joe's | at Joe's Diner"], photos: ["19:05-20:10 joes"], right: ["photos 19:05"] },
  "photos that do not say where": { told: ["19:40 Dinner was great"], photos: ["19:05-20:10 nowhere Grandma"], right: ["with Grandma (photos); photos 19:05"] },
  "a photo on a note without words": { told: ["19:20 @lake"], photos: ["19:05-20:10 lake Grandma"], right: ["with Grandma (photos); photos 19:05"] },
  "photos before and after a long dinner": { told: ["22:00 Dinner at Joe's was great | at Joe's Diner"], photos: ["18:50-19:00 joes Grandma", "20:40-20:50 joes Lena"], right: ["with Grandma (photos); with Lena Fischer (photos); photos 18:50 20:40"] },
  "a dinner made at home": { told: ["20:30 Made lasagna for dinner | ate lasagna"], photos: ["18:40-19:30 home Lena"], right: ["with Lena Fischer (photos); photos 18:40"] },
  "a picnic, told an hour after": { told: ["15:00 The picnic was lovely"], photos: ["12:30-14:00 lake Omar"], right: ["with Omar Haddad (photos); photos 12:30"] },
  "a run, with nobody in the photos": { told: ["09:30 Morning run along the lake, 5 miles"], photos: ["08:20-08:50 lake"], right: ["photos 08:20"] },
  "a concert at a place in the log": { told: ["23:50 Concert at the Blue Door!! So loud | at The Blue Door"], photos: ["21:00-23:15 blue Priya"], right: ["with Priya Nair (photos); photos 21:00"] },
  "visitors at home": { told: ["21:30 Grandma came over for dinner | with Grandma"], photos: ["18:10-20:40 home Grandma, Mom, Lena"], right: ["with Mom (photos); with Lena Fischer (photos); photos 18:10"] },
  "game night": { told: ["22:15 Game night at Omar's, lost at Catan again | played Catan, with Omar"], photos: ["19:30-22:00 bar Priya, Dana"], right: ["with Priya Nair (photos); with Dana Whitfield (photos); photos 19:30"] },
  "a wedding in two places": {
    told: ["22:30 Wedding of Dana and Omar. Cried twice. | with Dana, with Omar"],
    photos: ["14:00-15:10 church Dana, Omar, Mom", "18:00-22:10 lake Dana, Omar, Priya, Lena"],
    right: ["with Mom (photos); with Priya Nair (photos); with Lena Fischer (photos); photos 14:00 18:00"],
  },
  "next door to the place that was said": { told: ["21:00 Slept in, then brunch with Priya at Little Owl | at Little Owl, with Priya"], photos: ["11:10-12:00 blue Priya, Dana"], right: ["with Dana Whitfield (photos); photos 11:10"] },
  "cake at work": { told: ["16:20 Birthday cake at work for Omar | at Work, mentioned Omar"], photos: ["15:40-16:00 work Omar, Priya"], right: ["with Omar Haddad (photos); with Priya Nair (photos); photos 15:40"] },
  "someone on the phone and someone at the door": { told: ["23:20 Good talk with Dad on the phone, then Omar stopped by | with Dad call, with Omar"], photos: ["21:30-22:40 home Omar, Lena"], right: ["with Lena Fischer (photos); photos 21:30"] },
  "a day in another town": { told: ["21:00 Spent the day in Milwaukee | at Milwaukee"], photos: ["10:00-10:30 milw1 Dana", "13:00-14:00 milw2 Dana", "19:30-19:50 home Lena"], right: ["with Dana Whitfield (photos); photos 10:00 13:00"] },
  "a day in a town by its short name": { told: ["21:00 Spent the day in NYC | at NYC"], photos: ["13:00-14:00 york Dana", "19:30-19:50 home Lena"], right: ["with Dana Whitfield (photos); photos 13:00"] },
  "a lunch in another town": { told: ["21:00 Lunch in Milwaukee was great | at Milwaukee"], photos: ["10:00-10:30 milw1 Lena", "13:00-14:00 milw2 Dana", "19:30-19:50 home Lena"], right: ["with Dana Whitfield (photos); photos 13:00"] },
  "how you were with someone, when that was not said": { told: ["19:40 Dinner with Dana | with Dana unknown"], photos: ["19:05-20:10 lake Dana"], right: ["with Dana Whitfield (photos); photos 19:05"] },
  "somebody with a name that fits two": { told: ["22:00 Dinner was great"], photos: ["19:05-20:10 lake Sam?"], right: ["photos 19:05; who is Sam"] },
  "somebody who may be the one that was named": { told: ["22:00 Dinner with Sam Okafor | with Sam Okafor"], photos: ["19:05-20:10 lake Sam?"], right: ["photos 19:05; who is Sam"] },
  "somebody who cannot be the one that was named": { told: ["22:00 Dinner with Dana | with Dana"], photos: ["19:05-20:10 lake Sam?"], right: ["ask photos 19:05"] },
  "two names that may be the same": { told: ["22:00 Dinner with Sam | with Sam?"], photos: ["19:05-20:10 lake Sam?"], right: ["photos 19:05; who is Sam"] },
  "the one that was named, and somebody with a name that fits two": { told: ["22:00 Dinner with Dana | with Dana"], photos: ["19:05-20:10 lake Dana, Sam?"], right: ["photos 19:05; who is Sam"] },
  "someone Immich knows and the log does not": { told: ["22:00 Dinner was great"], photos: ["19:05-20:10 lake Grandma, new Nora Quinn"], right: ["with Grandma (photos); photos 19:05; who is Nora Quinn"] },
  "which Sam it was": { told: ["10:30 Coffee with Sam | with Sam?"], photos: ["10:10-10:25 lake Sam Reyes"], right: ["Sam is Sam Reyes; photos 10:10"] },
};

const SHARED_OUT: Record<string, Day> = {
  "a dinner and drinks after": {
    told: ["22:00 Dinner was great", "23:30 Drinks with Omar | with Omar"],
    photos: ["19:05-20:10 lake Grandma", "22:45-23:20 bar Omar, Priya"],
    right: ["with Grandma (photos); photos 19:05", "with Priya Nair (photos); photos 22:45"],
  },
  "two meals with the same person": {
    told: ["13:00 Lunch with Sam Okafor | with Sam Okafor", "20:30 Dinner with Sam Okafor | with Sam Okafor"],
    photos: ["12:30-12:50 lake Sam Okafor, Priya", "19:00-20:00 bar Sam Okafor"],
    right: ["with Priya Nair (photos); photos 12:30", "photos 19:00"],
  },
  "the walk home after dinner": { told: ["22:00 Dinner was great", "22:05 Walked home along the river"], photos: ["19:05-20:10 lake Grandma"], right: ["with Grandma (photos); photos 19:05", ""] },
  "a walk, and dinner with the same person": { told: ["22:00 Dinner with Dana | with Dana"], photos: ["17:10-17:30 lake Dana, Theo", "19:30-20:30 bar Dana, Lena"], right: ["with Lena Fischer (photos); photos 19:30"] },
  "an ordinary day": {
    told: ["08:10 Took Theo to school | with Theo", "12:45 Lunch at the office, leftovers", "18:20 Soccer practice with Theo, he scored twice | with Theo"],
    photos: ["17:20-18:10 lake Theo, Mia", "20:30 home Lena"],
    right: ["", "", "with Mia (photos); photos 17:20"],
  },
};

const ASKED_ABOUT: Record<string, Day> = {
  "a place that is not on the map yet, told hours later": { told: ["22:30 Dinner at Kasama was great | at Kasama"], photos: ["19:05-20:10 lake Grandma"], right: ["ask photos 19:05"] },
  "somebody else is in them": { told: ["22:00 Dinner with Dana | with Dana"], photos: ["19:05-20:10 lake Lena"], right: ["ask photos 19:05"] },
  "two places in one evening": { told: ["22:00 Dinner was great"], photos: ["17:30-17:50 lake Lena", "19:30-20:10 bar Grandma"], right: ["ask photos 19:30"] },
  "an outing told on another day": { told: ["- Went to the zoo"], photos: ["10:20-13:00 lake Theo, Mia"], right: ["ask photos 10:20"] },
  "an outing told hours later": { told: ["19:00 The picnic was lovely"], photos: ["12:30-14:00 lake Omar"], right: ["ask photos 12:30"] },
  "near the place that was said, and not at it": { told: ["22:00 Dinner at Joe's | at Joe's Diner"], photos: ["18:00-18:30 nearjoes Grandma"], right: ["ask photos 18:00"] },
  "a dinner that may have been at home": { told: ["22:00 Dinner was great"], photos: ["18:40-19:30 home Lena"], right: ["ask photos 18:40"] },
};

const NOT_OF_IT: Record<string, Day> = {
  "a book": { told: ["19:30 Finished Dune | read Dune"], photos: ["19:05-20:10 home Lena"], right: [""] },
  "a book, at a dinner": { told: ["19:30 Finished Dune | read Dune"], photos: ["19:05-20:10 joes Lena"], right: [""] },
  "a call": { told: ["19:30 Called Mom | with Mom call"], photos: ["19:05-20:10 lake Lena"], right: [""] },
  "a dinner alone": { told: ["22:00 Dinner by myself, finally some quiet"], photos: ["18:00-18:20 lake Lena"], right: [""] },
  "another meal": { told: ["14:00 Lunch with Dana | with Dana"], photos: ["19:05-20:10 lake Lena"], right: [""] },
  "another place": { told: ["22:00 Dinner at Joe's | at Joe's Diner"], photos: ["19:05-20:10 zoo Grandma"], right: [""] },
  "photos from later": { told: ["15:00 Coffee was great | drank coffee"], photos: ["19:05-20:10 lake Grandma"], right: [""] },
  "written somewhere else at that time": { told: ["19:30 @home Dinner was great"], photos: ["19:05-20:10 lake Grandma"], right: [""] },
  "an errand": { told: ["16:00 New tires on the car"], photos: ["15:00-15:40 lake Dana"], right: [""] },
  "how you feel": { told: ["12:00 Feeling great today"], photos: ["11:50-11:55 home Theo"], right: [""] },
  "a coffee at home": { told: ["08:00 Slept badly, coffee helped | drank coffee"], photos: ["07:40 home Theo"], right: [""] },
  "the gym": { told: ["18:30 Went to the gym"], photos: ["17:30-17:40 home Theo"], right: [""] },
  "a haircut": { told: ["16:40 Haircut"], photos: ["13:00-13:30 lake Omar"], right: [""] },
  "photos at work before a dinner out": { told: ["22:00 Dinner was great"], photos: ["17:10 work"], right: [""] },
  "photos at home before picking somebody up": { told: ["18:45 Picked up Mia from ballet | with Mia"], photos: ["16:30-17:00 home Theo, Mia"], right: [""] },
  "beers after a lunch at work": { told: ["20:15 Beers with the team after work"], photos: ["12:00-12:20 work Priya"], right: [""] },
  "the same person hours later": { told: ["10:30 Coffee with Priya | with Priya"], photos: ["19:00-20:00 lake Priya, Dana"], right: [""] },
};

const FROM_CALENDAR: Record<string, Day> = {
  "a dinner that we had": { told: ["22:00 We had a lovely dinner"], planned: [GRANDMA_AT_JOES], right: ["at Joe's Diner (calendar); with Grandma (calendar); plan Dinner with Grandma"] },
  "a dinner at the place that was planned": { told: ["21:00 Dinner at Joe's, so packed | at Joe's Diner"], planned: [GRANDMA_AT_JOES], right: ["with Grandma (calendar); plan Dinner with Grandma"] },
  "written at the place that was planned": { told: ["19:10 @joes So good"], planned: [GRANDMA_AT_JOES], right: ["at Joe's Diner (calendar); with Grandma (calendar); plan Dinner with Grandma"] },
  "the concert itself": {
    told: ["23:10 The concert was amazing"],
    planned: ["20:00-22:30 Concert with Priya Nair | The Blue Door, 1 Oak St, Chicago"],
    right: ["at The Blue Door (calendar); with Priya Nair (calendar); plan Concert with Priya Nair"],
  },
  "a show by its name, at a place that is new": {
    told: ["22:40 Hamilton was incredible!!"],
    planned: ["19:30-22:15 Hamilton w/ Mom | CIBC Theatre, 18 W Monroe St, Chicago"],
    right: ["at CIBC Theatre new (calendar); with Mom (calendar); plan Hamilton w/ Mom"],
  },
  "the one it was planned with": { told: ["22:00 Dinner with Dana | with Dana"], planned: ["19:00-21:00 Dinner with Dana and Omar @ Joe's"], right: ["at Joe's Diner (calendar); plan Dinner with Dana and Omar @ Joe's"] },
  "a photo shows that she came": {
    told: ["22:00 Dinner was lovely"],
    photos: ["18:40-19:00 joes Grandma"],
    planned: ["18:00-20:00 Dinner with Grandma and Lena | Joe's Diner, 5 Elm St, Chicago"],
    right: ["at Joe's Diner (photos); with Grandma (photos); photos 18:40; plan Dinner with Grandma and Lena"],
  },
  "she came, and it was somewhere else": { told: ["22:00 Dinner was lovely"], photos: ["18:40-19:00 lake Grandma"], planned: [GRANDMA_AT_JOES], right: ["with Grandma (photos); photos 18:40; plan Dinner with Grandma"] },
  "the dentist": { told: ["11:30 Dentist was quick"], planned: ["10:00-11:00 Dentist | Oak Street Dental, 12 Oak St, Chicago"], right: ["at Oak Street Dental new (calendar); plan Dentist"] },
  "a call": { told: ["17:00 Budget call went long"], planned: ["15:00-16:00 Budget call with Priya Nair"], right: ["with Priya Nair call (calendar); plan Budget call with Priya Nair"] },
  "a date at a place that was said": { told: ["21:45 Date night at The Violet Hour | at The Violet Hour"], planned: ["19:00-21:00 Date night with Lena Fischer"], right: ["with Lena Fischer (calendar); plan Date night with Lena Fischer"] },
  "a lunch by another name": { told: ["13:15 Ramen with Priya | ate ramen, with Priya"], planned: ["12:30-13:30 Lunch w/ Priya | The Blue Door, 1 Oak St, Chicago"], right: ["at The Blue Door (calendar); plan Lunch w/ Priya"] },
  "which Sam it was": { told: ["10:30 Coffee with Sam | with Sam?"], planned: ["10:00-11:00 Coffee w/ Sam Okafor"], right: ["Sam is Sam Okafor; plan Coffee w/ Sam Okafor"] },
  "which Sam, and where, by names alone": { told: ["09:10 Coffee with Sam before work | with Sam?"], planned: ["08:30-09:00 Sam Reyes @ Blue Door"], right: ["Sam is Sam Reyes; at The Blue Door (calendar); plan Sam Reyes @ Blue Door"] },
  "which Sam, by something that is on all day": { told: ["19:30 Dinner with Sam | with Sam?"], planned: ["all day Sam Okafor in town"], right: ["Sam is Sam Okafor"] },
};

const PLANS_ASKED_ABOUT: Record<string, Day> = {
  "a dinner, with nothing that says it was that one": { told: ["22:00 Dinner was lovely"], planned: [GRANDMA_AT_JOES], right: ["ask Dinner with Grandma"] },
  "a lunch": { told: ["13:30 Good lunch"], planned: ["12:00-13:00 Lunch with Omar"], right: ["ask Lunch with Omar"] },
  "a plan that is only names": { told: ["22:00 Dinner was great"], planned: ["19:00-21:00 Priya Nair @ Joe's"], right: ["ask Priya Nair @ Joe's"] },
  "a show that is called something": { told: ["23:00 What a show"], planned: ["19:30-22:00 Hadestown w/ Lena Fischer | Cadillac Palace, 151 W Randolph St, Chicago"], right: ["ask Hadestown w/ Lena Fischer"] },
};

const NOT_AS_PLANNED: Record<string, Day> = {
  "with somebody else": { told: ["22:00 Dinner with Dana | with Dana"], planned: [GRANDMA_AT_JOES], right: [""] },
  "somewhere else": { told: ["22:00 Dinner at Little Owl | at Little Owl"], planned: [GRANDMA_AT_JOES], right: [""] },
  "with people who have no names": { told: ["22:10 Pizza night with the neighbors | ate pizza"], planned: ["19:00-21:00 Dinner with Grandma"], right: [""] },
  "another meal": { told: ["13:30 Good lunch"], planned: [GRANDMA_AT_JOES], right: [""] },
  "written before it": { told: ["14:00 Looking forward to dinner tonight"], planned: [GRANDMA_AT_JOES], right: [""] },
  "it was cancelled": { told: ["22:00 Dinner with Grandma got cancelled, pizza instead | ate pizza, mentioned Grandma"], planned: [GRANDMA_AT_JOES], right: [""] },
  "it was cancelled, in another note": { told: ["15:00 Grandma cancelled tonight | mentioned Grandma", "22:00 Dinner was good"], planned: [GRANDMA_AT_JOES], right: ["", ""] },
  "someone was missed": { told: ["22:00 We had a lovely dinner, missed Grandma | mentioned Grandma"], planned: [GRANDMA_AT_JOES], right: [""] },
  "one of two lunches": { told: ["13:30 Good lunch"], planned: ["12:00-13:00 Lunch with Omar", "12:30-13:30 Lunch with Priya"], right: [""] },
  "something that is on all day": { told: ["22:00 Dinner was lovely"], planned: ["all day Grandma's birthday"], right: [""] },
  "at home": { told: ["20:30 Made pasta for dinner, stayed in | ate pasta"], planned: [GRANDMA_AT_JOES], right: [""] },
  "a call about it": { told: ["17:30 Called Grandma about dinner | with Grandma call"], planned: [GRANDMA_AT_JOES], right: [""] },
  "a meeting with nobody to say how": { told: ["10:20 Standup ran over again"], planned: ["09:30-09:45 Standup |  | Priya Nair, Omar Haddad"], right: [""] },
  "nothing to add": { told: ["20:50 Therapy was rough today"], planned: ["17:00-18:00 Therapy"], right: [""] },
};

/** Written after the rules, with what is right written down before trying them. */
const MORE_PHOTOS: Record<string, Day> = {
  "a brunch with two of three": { told: ["13:05 Brunch with Mom and Dad | with Mom, with Dad"], photos: ["11:20-12:30 lake Mom, Dad, Lena"], right: ["with Lena Fischer (photos); photos 11:20"] },
  "a game in the morning and a dinner, in one breath": {
    told: ["21:30 Theo's game in the morning, then pizza for dinner | with Theo, ate pizza"],
    photos: ["09:10-10:30 lake Theo, Dad", "18:30-18:45 home Theo, Mia"],
    right: ["with Dad (photos); with Mia (photos); photos 09:10 18:30"],
  },
  "a coffee before work": { told: ["09:40 Quick coffee with Priya before work | with Priya"], photos: ["08:50-09:05 bar Priya"], right: ["photos 08:50"] },
  "a lesson": { told: ["10:15 Swim lessons. Mia put her face in the water!! | with Mia"], photos: ["09:40-10:05 lake Mia, Lena"], right: ["with Lena Fischer (photos); photos 09:40"] },
  "a haircut, right after": { told: ["12:00 Haircut, finally"], photos: ["11:30-11:40 lake Theo"], right: [""] },
  "sushi": { told: ["21:00 Sushi at the new place on Clark with Lena, 10/10 | ate sushi, with Lena"], photos: ["19:15-20:10 bar Lena, Omar"], right: ["with Omar Haddad (photos); photos 19:15"] },
  "a date night, told late": { told: ["23:30 Date night"], photos: ["19:30-21:00 lake Lena"], right: ["with Lena Fischer (photos); photos 19:30"] },
  "a grocery run": { told: ["11:00 Grocery run"], photos: ["10:20-10:30 lake Theo"], right: [""] },
  "ran into somebody": { told: ["17:00 Ran into Omar at the store | with Omar"], photos: ["16:20-16:40 lake Theo, Mia"], right: [""] },
  "a game at home": { told: ["21:00 Played Wingspan with Lena, won by 3 | played Wingspan, with Lena"], photos: ["20:10-20:15 home Lena"], right: ["photos 20:10"] },
  "a holiday": {
    told: ["21:00 Thanksgiving was chaos, but good chaos"],
    photos: ["14:00-18:30 lake Mom, Dad, Grandma"],
    right: ["with Mom (photos); with Dad (photos); with Grandma (photos); photos 14:00"],
  },
  "trick or treating": { told: ["19:30 Halloween!! Theo went as a shark | with Theo"], photos: ["17:30-19:00 lake Theo, Mia, Lena"], right: ["with Mia (photos); with Lena Fischer (photos); photos 17:30"] },
  "a day of work at home": { told: ["18:00 Worked from home, nothing to report"], photos: ["12:10 home Theo"], right: [""] },
  "a museum that is not on the map, told on another day": { told: ["- Took the kids to the Museum of Science | at Museum of Science"], photos: ["11:00-14:50 lake Theo, Mia"], right: ["ask photos 11:00"] },
  "a walk after lunch": { told: ["14:30 Long walk with Dana after lunch | with Dana"], photos: ["12:20-12:40 bar Omar", "13:30-14:10 lake Dana, Priya"], right: ["with Priya Nair (photos); photos 13:30"] },
  "breakfast for dinner": { told: ["19:10 Breakfast tacos for dinner, Theo approved | ate tacos, with Theo"], photos: ["18:30-18:50 home Theo, Mia"], right: ["with Mia (photos); photos 18:30"] },
  "the same person at another place": { told: ["13:30 Lunch at Little Owl w/ Omar | at Little Owl, with Omar"], photos: ["12:30-13:20 joes Omar, Lena"], right: [""] },
  "a dinner with the kids and then drinks": {
    told: ["23:00 Early dinner with the kids, then drinks w/ Priya | with Priya"],
    photos: ["17:20-17:50 home Theo, Mia", "21:00-22:00 bar Priya"],
    right: ["with Theo (photos); with Mia (photos); photos 17:20 21:00"],
  },
  "a party that went past midnight": { told: ["24:40 Omar's housewarming, stayed way too late | with Omar"], photos: ["20:30-23:50 bar Omar, Priya, Dana"], right: ["with Priya Nair (photos); with Dana Whitfield (photos); photos 20:30"] },
  "a recital": { told: ["19:40 Kids' recital. I cried."], photos: ["18:00-19:10 church Theo, Mia, Grandma"], right: ["with Theo (photos); with Mia (photos); with Grandma (photos); photos 18:00"] },
  "a day on the couch": { told: ["17:00 Rain all day. Read on the couch"], photos: ["10:00 home Theo"], right: [""] },
  "taking somebody to the airport": { told: ["09:20 Dropped Grandma at the airport | with Grandma"], photos: ["08:00-08:10 home Grandma, Mom"], right: [""] },
  "a video call": { told: ["20:00 Zoom with Priya and Omar about the trip | with Priya video, with Omar video"], photos: ["19:10-19:30 home Theo"], right: [""] },
  "big news": { told: ["21:00 Got engaged!!!!"], photos: ["19:40-20:50 lake Lena"], right: ["ask photos 19:40"] },
  "a snowman": { told: ["15:30 First snow! Built a snowman in the backyard"], photos: ["14:30-15:10 home Theo, Mia"], right: ["with Theo (photos); with Mia (photos); photos 14:30"] },
  "a day at the beach, told in the evening": { told: ["18:00 Beach day"], photos: ["11:00-15:30 lake Theo, Mia"], right: ["ask photos 11:00"] },
  "a playdate with somebody new": { told: ["16:30 Playdate with Mia's friend from school | with Mia"], photos: ["14:30-16:00 lake Mia, new Ruby"], right: ["photos 14:30; who is Ruby"] },
  "a day of three things": {
    told: ["07:40 5k before work", "13:00 Tacos with Omar | ate tacos, with Omar", "20:10 Grilled salmon on the patio | ate salmon"],
    photos: ["07:10-07:15 lake", "12:20-12:40 bar Omar, Priya", "18:50-19:30 home Lena, Theo"],
    right: ["photos 07:10", "with Priya Nair (photos); photos 12:20", "with Lena Fischer (photos); with Theo (photos); photos 18:50"],
  },
  "on the way there": { told: ["09:00 On the way to Milwaukee with Dana | with Dana"], photos: ["10:00-10:30 milw1 Dana"], right: ["photos 10:00"] },
  "both of them": {
    told: ["22:30 Sam's birthday dinner at Joe's | with Sam?, at Joe's Diner"],
    photos: ["19:00-21:00 joes Sam Okafor, Sam Reyes, Lena"],
    right: ["with Sam Okafor (photos); with Sam Reyes (photos); with Lena Fischer (photos); photos 19:00"],
  },
  "just the two of us": { told: ["21:30 Omar couldn't make it, so just me and Lena | mentioned Omar, with Lena"], photos: ["19:10-20:30 kasama Lena"], right: ["photos 19:10"] },
  "alone, and nobody in the photos": { told: ["16:00 Solo trip to the museum, heaven"], photos: ["13:00-15:30 lake"], right: ["photos 13:00"] },
  "apples": { told: ["14:20 Picked apples with the kids!"], photos: ["11:30-13:50 lake Theo, Mia, Lena"], right: ["with Theo (photos); with Mia (photos); with Lena Fischer (photos); photos 11:30"] },
  "lights at the zoo": {
    told: ["20:30 Christmas lights at the zoo"],
    photos: ["18:00-19:45 zoo Theo, Mia, Lena"],
    right: ["at Lincoln Park Zoo (photos); with Theo (photos); with Mia (photos); with Lena Fischer (photos); photos 18:00"],
  },
  "sick at home": { told: ["19:00 Sick all day, Lena brought soup | with Lena, ate soup"], photos: ["13:00 home Theo", "18:20 home Lena"], right: ["photos 18:20"] },
  "somebody by what they are to you": { told: ["21:00 Dinner with my sister"], photos: ["18:30-19:45 bar Lena"], right: ["with Lena Fischer (photos); photos 18:30"] },
  "a dinner with the team, and a photo at home": { told: ["22:00 Dinner with the team"], photos: ["18:40-19:00 home Theo"], right: [""] },
  "a walk at lunch": { told: ["13:10 Lunch break walk"], photos: ["12:40-13:00 lake"], right: ["photos 12:40"] },
  "drinks after a dinner nobody wrote about": { told: ["23:30 Drinks at The Violet Hour | at The Violet Hour"], photos: ["18:30-19:00 joes Grandma", "21:45-22:50 bar Priya"], right: ["with Priya Nair (photos); photos 21:45"] },
};

const MORE_PLANS: Record<string, Day> = {
  "a physical": { told: ["10:40 Physical went fine, blood pressure ok"], planned: ["09:30-10:15 Annual physical | Northside Medical, 100 N State St, Chicago"], right: ["at Northside Medical new (calendar); plan Annual physical"] },
  "a book club": { told: ["21:30 Book club was fun, nobody finished the book"], planned: ["19:00-21:00 Book club at Dana's |  | Dana Whitfield, Priya Nair"], right: ["with Dana Whitfield (calendar); with Priya Nair (calendar); plan Book club at Dana's"] },
  "skipped": { told: ["19:00 Skipped the gym again"], planned: ["17:30-18:30 Gym with Omar"], right: [""] },
  "one of the two it was planned with": { told: ["13:20 Lunch with Omar, he's moving to Denver! | with Omar"], planned: ["12:00-13:00 Lunch Omar/Priya @ Kasama"], right: ["at Kasama (calendar); plan Lunch Omar/Priya @ Kasama"] },
  "a flight": { told: ["10:30 Flight to Denver was smooth"], planned: ["07:15-09:55 Flight to Denver (UA 1234)"], right: [""] },
  "we laughed": { told: ["22:15 Great dinner, we laughed so much"], planned: ["18:30-20:30 Dinner: Dana & Omar | Kasama"], right: ["at Kasama (calendar); with Dana Whitfield (calendar); with Omar Haddad (calendar); plan Dinner: Dana & Omar"] },
  "a musical with somebody": { told: ["22:50 Theater with Mom. Hadestown. Wow. | with Mom"], planned: ["19:30-22:00 Hadestown | Cadillac Palace, 151 W Randolph St, Chicago"], right: ["at Cadillac Palace new (calendar); plan Hadestown"] },
  "yoga": { told: ["19:15 Yoga. Needed that."], planned: ["18:00-19:00 Yoga w/ Priya | CorePower, 2 N State St, Chicago"], right: ["at CorePower new (calendar); with Priya Nair (calendar); plan Yoga w/ Priya"] },
  "worked late": { told: ["21:00 Worked late, ordered in"], planned: ["19:00-20:30 Dinner with Lena | The Violet Hour"], right: [""] },
  "it was moved": { told: ["10:30 Dentist moved me to next week"], planned: ["10:00-10:45 Dentist | Oak Street Dental, 12 Oak St, Chicago"], right: [""] },
  "a late dinner": { told: ["22:30 Lena's flight got in late, dinner at 9 | with Lena"], planned: ["18:30-20:00 Dinner with Lena Fischer | The Violet Hour, 1520 N Damen Ave, Chicago"], right: ["at The Violet Hour (calendar); plan Dinner with Lena Fischer"] },
  "a happy hour": { told: ["19:30 Happy hour was a bust"], planned: ["17:00-19:00 Team happy hour | Kasama"], right: ["at Kasama (calendar); plan Team happy hour"] },
  "church, then brunch": { told: ["12:40 Church, then brunch with Grandma | with Grandma"], planned: ["09:00-10:00 Church", "11:00-12:30 Brunch w/ Grandma and Lena @ Little Owl"], right: ["at Little Owl (calendar); plan Brunch w/ Grandma and Lena @ Little Owl"] },
  "a concert told on another day": { told: ["- The concert was great"], planned: ["20:00-22:30 Concert with Priya Nair | The Blue Door, 1 Oak St, Chicago"], right: ["at The Blue Door (calendar); with Priya Nair (calendar); plan Concert with Priya Nair"] },
  "a dinner told on another day": { told: ["- Dinner was great"], planned: [GRANDMA_AT_JOES], right: ["ask Dinner with Grandma"] },
  "all of it said": { told: ["12:50 Walk with Omar | with Omar"], planned: ["12:00-12:45 Walk with Omar"], right: ["plan Walk with Omar"] },
  "a class for a child": { told: ["11:10 Theo's swim class was packed | with Theo"], planned: ["10:00-10:45 Theo swim class | Welles Park, 2333 W Sunnyside Ave, Chicago"], right: ["at Welles Park new (calendar); plan Theo swim class"] },
  "a birthday that somebody else has": { told: ["20:00 Watched the game at home | watched the game"], planned: ["18:00-21:00 Omar's birthday party | The Violet Hour"], right: [""] },
  "a delivery": { told: ["15:00 Couch finally arrived"], planned: ["12:00-16:00 Couch delivery"], right: [""] },
  "a meeting at work": { told: ["11:30 Presented to the board, went ok"], planned: ["10:00-11:00 Board meeting | HQ, 200 W Adams St, Chicago | Priya Nair"], right: ["at HQ new (calendar); with Priya Nair (calendar); plan Board meeting"] },
};

/** One note often tells of several things, one after the other. */
const SEVERAL_THINGS: Record<string, Day> = {
  "a day off": {
    told: ["22:30 Slept in. Brunch at Little Owl with Priya. Walked along the lake with the dog. Made chili for dinner, watched Dune with Lena. | at Little Owl, with Priya, ate chili, watched Dune, with Lena"],
    photos: ["11:10-12:00 owl Priya, Dana", "14:10-14:40 lake", "18:30-18:40 home Lena, Theo"],
    right: ["with Dana Whitfield (photos); with Theo (photos); photos 11:10 14:10 18:30"],
  },
  "the zoo and then a dinner": {
    told: ["21:00 Zoo with the kids. Then dinner at Joe's with Grandma. | at Joe's Diner, with Grandma"],
    photos: ["10:20-13:00 zoo Theo, Mia", "18:00-19:30 joes Grandma, Mom"],
    right: ["at Lincoln Park Zoo (photos); with Theo (photos); with Mia (photos); with Mom (photos); photos 10:20 18:00"],
  },
  "a day of work": {
    told: ["21:30 Took Theo to school, worked all morning. Lunch with Omar. Soccer practice. Leftovers for dinner. | with Theo, with Omar"],
    photos: ["12:20-12:40 bar Omar, Priya", "17:20-18:10 lake Theo, Mia"],
    right: ["with Priya Nair (photos); with Mia (photos); photos 12:20 17:20"],
  },
  "errands in between": {
    told: ["22:45 Coffee with Dana, ran errands, picked up Mia from ballet. Dinner was just me and Lena at Kasama | with Dana, with Mia, with Lena, at Kasama"],
    photos: ["10:10-10:15 bar Dana", "19:30-20:40 kasama Lena"],
    right: ["photos 10:10 19:30"],
  },
  "a museum all day": {
    told: ["23:50 Breakfast at home. Museum all day with Theo. Drinks with Omar after. | with Theo, with Omar"],
    photos: ["11:00-14:50 lake Theo, Lena", "21:45-22:50 bar Omar, Priya"],
    right: ["with Lena Fischer (photos); with Priya Nair (photos); photos 11:00 21:45"],
  },
  "a call in between": {
    told: ["17:00 Called Mom. Brunch with the kids. Omar came over for a game. | with Mom call, with Omar"],
    photos: ["10:00-10:40 bar Theo, Mia", "15:00-16:30 home Omar, Lena"],
    right: ["with Theo (photos); with Mia (photos); with Lena Fischer (photos); photos 10:00 15:00"],
  },
  "two notes, each with more than one thing": {
    told: ["13:30 Slow morning. Pancakes with the kids, then the library | ate pancakes", "22:00 Walked to Joe's for dinner with Grandma. Ice cream after. | at Joe's Diner, with Grandma, ate ice cream"],
    photos: ["08:40-09:00 home Theo, Mia", "18:30-19:40 joes Grandma, Lena", "20:05-20:15 nearjoes Grandma, Lena"],
    right: ["with Theo (photos); with Mia (photos); photos 08:40", "with Lena Fischer (photos); photos 18:30 20:05"],
  },
  "a lunch nobody wrote about": { told: ["20:30 Long day at work. Finished the report. Made tacos. | ate tacos"], photos: ["12:20-12:40 lake Dana"], right: [""] },
  "from morning to evening": {
    told: ["21:10 Morning run, then coffee with Dana at Little Owl. Afternoon at the zoo with Theo and Mia. Home by six, dinner was leftovers. | with Dana, at Little Owl, with Theo, with Mia"],
    photos: ["07:20-07:30 lake", "08:40-09:10 owl Dana, Priya", "14:00-16:30 zoo Theo, Mia, Lena"],
    right: ["at Lincoln Park Zoo (photos); with Priya Nair (photos); with Lena Fischer (photos); photos 07:20 08:40 14:00"],
  },
  "one dinner in three sentences": {
    told: ["21:30 Dinner at Joe's. Grandma told the story about the boat again. Then we had pie. | at Joe's Diner, with Grandma, ate pie"],
    photos: ["18:50-20:20 joes Grandma, Lena"],
    right: ["with Lena Fischer (photos); photos 18:50"],
  },
  "a dinner and the walk home": { told: ["22:05 Dinner was great. Walked home along the river."], photos: ["19:05-20:10 lake Grandma"], right: ["with Grandma (photos); photos 19:05"] },
  "a lunch at a place that was said, and a dinner": {
    told: ["22:00 Lunch at Joe's. Dinner was great. | at Joe's Diner"],
    photos: ["12:30-12:40 joes Omar", "19:05-20:10 bar Grandma"],
    right: ["with Omar Haddad (photos); with Grandma (photos); photos 12:30 19:05"],
  },
  "spoken without a stop": {
    told: ["15:30 so this morning I took Theo to the zoo and then we had lunch at Joe's with Grandma and after that I went home and took a nap | with Theo, at Joe's Diner, with Grandma"],
    photos: ["09:40-11:30 zoo Theo, Mia", "12:20-13:10 joes Theo, Grandma, Mom"],
    right: ["at Lincoln Park Zoo (photos); with Mia (photos); with Mom (photos); photos 09:40 12:20"],
  },
  "two notes about one dinner": {
    told: ["19:40 @joes Best tacos ever ++ 22:30 Dinner with Dana was so good, home now | with Dana, ate tacos"],
    photos: ["19:05-20:10 joes Dana, Lena"],
    right: ["at Joe's Diner (photos); with Lena Fischer (photos); photos 19:05"],
  },
  "two notes about one lunch": { told: ["12:50 Lunch with Omar ++ 13:40 Still full from those dumplings | with Omar, ate dumplings"], photos: ["12:20-12:40 bar Omar, Priya"], right: ["with Priya Nair (photos); photos 12:20"] },
  "a dinner that was planned, after a lunch with somebody else": {
    told: ["23:30 Lunch at Joe's with Omar. Dinner was lovely, we stayed until eleven | at Joe's Diner, with Omar"],
    planned: ["19:00-21:00 Dinner with Grandma | The Violet Hour, 1520 N Damen Ave, Chicago"],
    right: ["at The Violet Hour (calendar); with Grandma (calendar); plan Dinner with Grandma"],
  },
  "two plans on one day": {
    told: ["23:55 Dentist, then lunch with Omar. Concert at night was amazing. | with Omar"],
    planned: ["09:00-10:00 Dentist | Oak Street Dental, 12 Oak St, Chicago", "20:00-22:30 Concert with Priya Nair | The Blue Door, 1 Oak St, Chicago"],
    right: ["at Oak Street Dental new (calendar); at The Blue Door (calendar); with Priya Nair (calendar); plan Dentist & Concert with Priya Nair"],
  },
};

/** A third round, again with what is right written down before trying it. */
const STILL_MORE: Record<string, Day> = {
  "a fort at home": { told: ["13:10 Slept till 10. Pancakes. Then Theo and I built a fort in the living room. | with Theo, ate pancakes"], photos: ["10:30-10:45 home Theo, Mia", "12:00-12:40 home Theo, Mia"], right: ["with Mia (photos); photos 10:30 12:00"] },
  "a dinner on a trip for work": {
    told: ["22:15 Flew to Milwaukee for work. Hotel is fine. Dinner with the sales team at some steakhouse. | at Milwaukee"],
    photos: ["19:00-20:45 milw1 Omar"],
    right: ["with Omar Haddad (photos); photos 19:00"],
  },
  "the gym and an errand": { told: ["10:30 Gym, then dropped off the dry cleaning"], photos: ["09:00 home Mia"], right: [""] },
  "an appointment and a lunch": { told: ["14:00 Took Grandma to her eye appointment, then lunch just the two of us | with Grandma"], photos: ["12:30-12:50 bar Grandma"], right: ["photos 12:30"] },
  "an anniversary": { told: ["23:00 Can't believe it's been 10 years. Dinner at Little Owl to celebrate | at Little Owl"], photos: ["19:30-21:45 owl Lena"], right: ["with Lena Fischer (photos); photos 19:30"] },
  "a day by its parts": {
    told: ["21:40 Morning: dentist. Afternoon: Theo's school play. Evening: collapsed. | mentioned Theo"],
    photos: ["14:10-15:30 church Theo, Grandma"],
    right: ["with Theo (photos); with Grandma (photos); photos 14:10"],
  },
  "somebody who stays another night": {
    told: ["22:30 Omar's flight was cancelled so he's staying another night. Takeout and a movie. | with Omar"],
    photos: ["19:00-19:10 home Omar, Lena"],
    right: ["with Lena Fischer (photos); photos 19:00"],
  },
  "a bad date": { told: ["21:30 Worst date ever. He talked about crypto for two hours."], photos: ["17:00-17:20 lake Dana"], right: [""] },
  "a day in Milwaukee with somebody": {
    told: ["21:20 Drove up to Milwaukee to see Omar. Custard!! Back by 9. | with Omar, at Milwaukee"],
    photos: ["12:30-12:40 milw1 Omar", "15:00-15:20 milw2 Omar, Priya"],
    right: ["with Priya Nair (photos); photos 12:30 15:00"],
  },
  "shopping and a game": {
    told: ["15:45 Costco with Lena, then Theo's soccer game, they lost 4-1 but he didn't care | with Lena, with Theo"],
    photos: ["10:30 home Mia", "13:40-15:10 lake Theo, Dad"],
    right: ["with Dad (photos); photos 13:40"],
  },
  "a party that you did not go to": {
    told: ["23:00 Didn't go to the party. Stayed in and watched The Bear. | watched The Bear"],
    photos: ["19:00-19:15 home Lena"],
    planned: ["20:00-23:00 Omar's party | The Violet Hour"],
    right: [""],
  },
  "a hike with one of two": { told: ["19:30 Beautiful hike at Starved Rock with Priya & Sam | with Priya, with Sam?"], photos: ["11:00-14:30 lake Priya, Sam Reyes"], right: ["Sam is Sam Reyes; photos 11:00"] },
  "a lunch at the desk at home": { told: ["17:00 Leftover pizza for lunch, zoom calls all afternoon | ate pizza"], photos: ["12:15 home Mia", "16:10 home Mia"], right: ["with Mia (photos); photos 12:15"] },
  "a haircut and then drinks": {
    told: ["23:55 Haircut. Then drinks w/ Dana & Omar at The Violet Hour, stayed way too late | with Dana, with Omar, at The Violet Hour"],
    photos: ["20:00-23:00 bar Dana, Omar, Priya"],
    right: ["with Priya Nair (photos); photos 20:00"],
  },
  "walked home the long way": { told: ["18:30 Good therapy session. Walked home the long way."], photos: ["17:50-18:05 lake"], right: ["photos 17:50"] },
  "a sick child": { told: ["23:30 Theo threw up twice. Long night. | with Theo"], photos: ["16:00-16:20 lake Theo, Mia"], right: [""] },
  "somebody's parents": { told: ["21:00 Met Omar's parents! | with Omar"], photos: ["18:00-20:30 bar Omar, new Carol"], right: ["photos 18:00; who is Carol"] },
  "the best concert": { told: ["23:40 Ok that was the best concert of my life"], photos: ["20:10-23:00 blue Priya"], right: ["with Priya Nair (photos); photos 20:10"] },
  "a boring day": { told: ["17:00 Ordered a new couch online. Boring day."], photos: ["12:00-12:30 lake Theo"], right: [""] },
  "somebody in town": { told: ["17:45 Dana's in town! Coffee, then walked around downtown for hours | with Dana"], photos: ["13:00-13:20 bar Dana", "14:30-17:00 lake Dana"], right: ["photos 13:00 14:30"] },
  "a potluck": { told: ["13:00 Potluck at church after the service"], photos: ["11:45-12:40 church Grandma, Mom"], right: ["with Grandma (photos); with Mom (photos); photos 11:45"] },
  "grilling at somebody's": { told: ["21:30 Grilled at Omar's. Mia fell asleep in the car. | with Omar, with Mia"], photos: ["17:00-19:30 bar Omar, Dana, Theo"], right: ["with Dana Whitfield (photos); with Theo (photos); photos 17:00"] },
  "an interview": { told: ["12:20 Interview went well I think"], photos: ["11:00-11:40 work Priya"], right: [""] },
  "a swim at night": { told: ["23:10 Night swim!!!"], photos: ["22:00-22:50 lake Lena, Omar"], right: ["with Lena Fischer (photos); with Omar Haddad (photos); photos 22:00"] },
  "tickets": { told: ["20:00 Bought tickets for Hamilton"], photos: ["18:30-19:50 joes Grandma"], right: [""] },
  "a first day at school": { told: ["09:10 Theo's first day of kindergarten | with Theo"], photos: ["08:00-08:20 home Theo, Mia, Lena"], right: ["with Mia (photos); with Lena Fischer (photos); photos 08:00"] },
  "nothing much": { told: ["20:00 Nothing much. Laundry."], photos: ["10:00 home Theo"], right: [""] },
  "a lunch at work": { told: ["12:50 Lunch. Fine."], photos: ["12:20 work Omar"], right: ["ask photos 12:20"] },
  "karaoke": { told: ["24:30 Karaoke with the crew, I did Bohemian Rhapsody"], photos: ["21:30-23:50 bar Omar, Dana, Priya"], right: ["with Omar Haddad (photos); with Dana Whitfield (photos); with Priya Nair (photos); photos 21:30"] },
  "a dinner at home and a visitor": {
    told: ["21:45 Dinner at home. Then Dana came by with her new puppy | with Dana"],
    photos: ["18:20 home Lena, Theo", "20:30-21:10 home Dana, Lena"],
    right: ["with Lena Fischer (photos); with Theo (photos); photos 18:20 20:30"],
  },
  "a haircut that was planned": { told: ["15:10 Haircut"], planned: ["14:00-14:45 Haircut w/ Marco | Fringe Salon, 900 W Randolph St, Chicago"], right: ["at Fringe Salon new (calendar); plan Haircut w/ Marco"] },
  "the vet": { told: ["11:30 Vet was $300..."], planned: ["10:30-11:00 Vet - Biscuit | Paws Clinic, 5 Elm St, Chicago"], right: ["at Paws Clinic new (calendar); plan Vet - Biscuit"] },
  "poker": { told: ["23:50 Poker night, down 40 bucks"], planned: ["19:30-23:00 Poker @ Omar's |  | Omar Haddad, Sam Okafor"], right: ["with Omar Haddad (calendar); with Sam Okafor (calendar); plan Poker @ Omar's"] },
  "a visit all day": { told: ["20:00 Long drive but made it to Mom's | with Mom"], planned: ["all day Visit Mom"], right: [""] },
  "a review": {
    told: ["16:30 Quarterly review took forever"],
    planned: ["13:00-15:00 Quarterly review | HQ, 200 W Adams St, Chicago | Priya Nair, Omar Haddad"],
    right: ["at HQ new (calendar); with Priya Nair (calendar); with Omar Haddad (calendar); plan Quarterly review"],
  },
  "an anniversary that was planned": { told: ["22:30 Anniversary dinner. Kasama lives up to the hype. | at Kasama"], planned: ["18:00-20:30 Kasama w/ Lena"], right: ["with Lena Fischer (calendar); plan Kasama w/ Lena"] },
  "bailed": { told: ["21:00 Bailed on book club, too tired"], planned: ["19:00-21:00 Book club at Dana's |  | Dana Whitfield"], right: [""] },
  "drinks with one of two": { told: ["22:00 Omar and I finally caught up over drinks | with Omar"], planned: ["19:00-21:00 Drinks w/ Omar and Priya | The Violet Hour"], right: ["at The Violet Hour (calendar); plan Drinks w/ Omar and Priya"] },
  "a conference at school": {
    told: ["17:30 Parent-teacher conference at 4, Theo's doing fine | mentioned Theo"],
    planned: ["16:00-16:30 Parent-teacher conference | Lincoln Elementary, 615 W Kemper Pl, Chicago"],
    right: ["at Lincoln Elementary new (calendar); plan Parent-teacher conference"],
  },
  "a dinner and drinks that were planned": { told: ["21:00 Dinner was nice"], planned: ["18:00-19:30 Dinner with Omar", "20:00-22:00 Drinks with Priya"], right: ["ask Dinner with Omar"] },
  "tennis with one of two": { told: ["10:30 Tennis with Sam, got destroyed | with Sam?"], planned: ["09:00-10:00 Tennis w/ Sam R."], right: ["Sam is Sam Reyes; plan Tennis w/ Sam R."] },
  "a massage": { told: ["18:20 Massage. Heaven."], planned: ["16:30-17:45 Massage | Spa Sol, 2 Oak St, Chicago"], right: ["at Spa Sol new (calendar); plan Massage"] },
  "a film": {
    told: ["23:00 Went to see the new Nolan movie"],
    planned: ["19:00-21:45 Movie with Lena Fischer | Music Box Theatre, 3733 N Southport Ave, Chicago"],
    right: ["at Music Box Theatre new (calendar); with Lena Fischer (calendar); plan Movie with Lena Fischer"],
  },
  "a family by its name": { told: ["10:00 Breakfast with the Haddads"], planned: ["08:30-09:30 Breakfast | Lou Mitchell's, 565 W Jackson Blvd, Chicago | Omar Haddad"], right: ["ask Breakfast"] },
  "photos and a plan": {
    told: ["22:30 Dinner with Dana and her sister, such a good night | with Dana"],
    photos: ["19:15-19:20 kasama Dana, new Julia"],
    planned: ["19:00-21:00 Dinner w/ Dana | Kasama"],
    right: ["at Kasama (calendar); photos 19:15; plan Dinner w/ Dana; who is Julia"],
  },
  "photos of something else than was planned": { told: ["22:00 Dinner was fun"], photos: ["19:10-20:40 bar Omar, Priya"], planned: [GRANDMA_AT_JOES], right: ["with Omar Haddad (photos); with Priya Nair (photos); photos 19:10"] },
  "sledding": {
    told: ["16:00 We took the kids sledding and then had cocoa"],
    photos: ["13:00-14:40 lake Theo, Mia, Lena"],
    planned: ["15:00-16:00 Call with Priya"],
    right: ["with Theo (photos); with Mia (photos); with Lena Fischer (photos); photos 13:00"],
  },
  "a movie night": { told: ["21:00 Movie night with the kids"], photos: ["19:00 home Theo, Mia"], right: ["with Theo (photos); with Mia (photos); photos 19:00"] },
  "a dinner at Grandma's": { told: ["20:00 Sunday dinner at Grandma's | with Grandma"], photos: ["16:50-18:40 bar Grandma, Mom, Dad, Theo"], right: ["with Mom (photos); with Dad (photos); with Theo (photos); photos 16:50"] },
  "two notes about one museum": { told: ["12:10 At the museum with Theo ++ 15:20 That museum was huge. My feet hurt | with Theo"], photos: ["12:00-14:45 lake Theo, Mia"], right: ["with Mia (photos); photos 12:00"] },
  "three short notes": {
    told: ["09:00 Coffee and emails | drank coffee", "13:20 Lunch with Priya | with Priya", "21:00 Quiet evening"],
    photos: ["12:40-12:50 bar Priya, Omar", "18:00-18:20 home Lena"],
    right: ["", "with Omar Haddad (photos); photos 12:40", ""],
  },
  "a tooth": { told: ["19:00 Theo lost his first tooth!! | with Theo"], photos: ["18:40-18:50 home Theo, Lena"], right: ["with Lena Fischer (photos); photos 18:40"] },
  "chores": { told: ["16:00 Groceries, laundry, meal prep. Exciting stuff."], photos: ["11:30-12:30 lake Omar"], right: [""] },
  "an argument": { told: ["20:40 Argued with my sister about the wedding"], photos: ["18:50-20:10 joes Grandma, Mom"], right: [""] },
  "a tasting and a dinner": {
    told: ["22:40 Wine tasting then dinner at Kasama | at Kasama"],
    photos: ["16:00-17:30 lake Dana, Lena", "19:00-21:00 kasama Dana, Lena"],
    // Told hours later, and nobody knows where Kasama is: that is asked, as above.
    right: ["ask photos 19:00"],
  },
};

/** Things done with somebody, which say by themselves that you were there together, or leave that open. */
const DONE_TOGETHER: Record<string, Day> = {
  "tennis": { told: ["12:30 Tennis was brutal"], planned: ["10:00-11:00 Tennis with Omar"], right: ["with Omar Haddad (calendar); plan Tennis with Omar"] },
  "a cheese tasting": { told: ["20:40 The cheese tasting was fun"], planned: ["18:00-20:00 Cheese tasting with Dana"], right: ["with Dana Whitfield (calendar); plan Cheese tasting with Dana"] },
  "the zoo": { told: ["15:20 Zoo was packed"], planned: ["13:00-15:00 Zoo with Grandma"], right: ["with Grandma (calendar); plan Zoo with Grandma"] },
  "climbing": { told: ["21:10 Climbing kicked my butt"], planned: ["19:00-21:00 Climbing w/ Priya"], right: ["with Priya Nair (calendar); plan Climbing w/ Priya"] },
  "golf": { told: ["18:30 Golf was a disaster"], planned: ["13:00-17:30 Golf with Dad"], right: ["with Dad (calendar); plan Golf with Dad"] },
  "board games": { told: ["23:20 Board games until late"], planned: ["19:00-23:00 Board games with Theo and Mia"], right: ["with Theo (calendar); with Mia (calendar); plan Board games with Theo and Mia"] },
  "a swim": { told: ["09:15 Swimming was cold"], planned: ["08:00-09:00 Swim with Lena Fischer"], right: ["with Lena Fischer (calendar); plan Swim with Lena Fischer"] },
  "a gallery": { told: ["17:15 That gallery was weird"], planned: ["15:30-17:00 Gallery with Dana"], right: ["with Dana Whitfield (calendar); plan Gallery with Dana"] },
  // Something you do on many days, alone or not.
  "a run": { told: ["08:10 Slow run but nice out"], planned: ["07:00-08:00 Run with Omar"], right: ["ask Run with Omar"] },
  "the gym": { told: ["18:50 Gym was packed"], planned: ["17:30-18:30 Gym with Omar"], right: ["ask Gym with Omar"] },
  // These may just as well have been a call.
  "a review at work": { told: ["16:20 Quarterly review went fine"], planned: ["15:00-16:00 Quarterly review with Dana"], right: [""] },
  "an interview": { told: ["11:20 Interview went really well"], planned: ["10:00-11:00 Interview with Priya Nair"], right: [""] },
  "a planning session": { told: ["14:30 Budget planning took forever"], planned: ["13:00-14:00 Budget planning with Omar"], right: [""] },
  "photos of tennis": { told: ["12:30 Tennis was brutal"], photos: ["10:15-10:50 lake Omar"], right: ["with Omar Haddad (photos); photos 10:15"] },
  "photos of soccer": { told: ["11:30 Soccer in the mud"], photos: ["10:00-10:40 lake Theo, new Coach Ray"], right: ["with Theo (photos); photos 10:00; who is Coach Ray"] },
  "photos of a tasting": { told: ["17:40 Whiskey tasting was a lot"], photos: ["15:30-16:20 bar Dana"], right: ["with Dana Whitfield (photos); photos 15:30"] },
  "a new racket": { told: ["12:40 Bought a new tennis racket"], photos: ["10:50-11:20 lake Omar"], right: [""] },
  "a sore elbow": { told: ["12:40 Tennis elbow is back"], photos: ["10:50-11:20 lake Omar"], right: [""] },
  "golf on the couch": { told: ["17:20 Watched golf on the couch"], photos: ["15:30-15:50 lake Omar"], right: [""] },
  "a yoga mat": { told: ["18:10 New yoga mat arrived"], photos: ["16:30-16:40 lake Lena"], right: [""] },
};

/** Each of these is here for a rule that no other day needs. */
const ONE_RULE_EACH: Record<string, Day> = {
  "taken to ballet, and photos from the morning": { told: ["20:30 Took Mia to ballet | with Mia"], photos: ["11:00-11:30 lake Mia"], right: [""] },
  "a lunch on a holiday, and something else in the evening": {
    told: ["22:00 Christmas lunch with everyone was a feast"],
    photos: ["12:30-14:00 lake Grandma, Mom", "19:00-19:40 bar Omar"],
    right: ["with Grandma (photos); with Mom (photos); photos 12:30"],
  },
  "with the one who was named, around the corner from the place": { told: ["22:00 Dinner at Joe's with Dana | at Joe's Diner, with Dana"], photos: ["20:20-20:50 nearjoes Dana, Lena"], right: ["ask photos 20:20"] },
  "back in the evening from a day in another town": { told: ["21:00 Spent the day in Milwaukee | at Milwaukee"], photos: ["18:00-19:30 bar Omar"], right: [""] },
  "written where the photos of one of two places are from": { told: ["15:00 @lake Long lunch"], photos: ["11:10-11:20 bar Lena", "13:00-13:40 lake Omar"], right: ["with Omar Haddad (photos); photos 13:00"] },
  "a walk in the town you live in": { told: ["21:00 Long walk through Chicago | at Chicago"], photos: ["10:00-10:30 lake Omar"], right: ["ask photos 10:00"] },
  "the zoo, told at night": { told: ["21:00 Took the kids to the zoo"], photos: ["10:20-11:50 zoo Theo, Mia"], right: ["at Lincoln Park Zoo (photos); with Theo (photos); with Mia (photos); photos 10:20"] },
  "a walk that was before the dinner it is told after": { told: ["21:30 Dinner at Joe's was great. Also walked along the lake with the kids | at Joe's Diner"], photos: ["12:10-12:40 lake Theo, Mia"], right: ["ask photos 12:10"] },
  "somebody else, right after the dinner": { told: ["22:00 Dinner at Joe's | at Joe's Diner"], photos: ["19:00-20:00 joes Grandma", "20:30-20:40 nearjoes Omar"], right: ["with Grandma (photos); photos 19:00"] },
  "a dinner and drinks, both told at the end of the night": {
    told: ["23:55 Dinner was great", "23:56 Drinks were great"],
    photos: ["19:10-20:10 lake Grandma", "22:30-23:30 bar Omar"],
    right: ["with Grandma (photos); photos 19:10", "with Omar Haddad (photos); photos 22:30"],
  },
  "at the place that was named, with somebody who was there all evening": {
    told: ["19:30 At Joe's, finally | at Joe's Diner", "21:00 Still full from tonight with Dana | with Dana"],
    photos: ["19:05-19:10 joes Dana, Grandma"],
    right: ["with Dana Whitfield (photos); with Grandma (photos); photos 19:05", ""],
  },
  "a place that is not on the map yet, and nobody in the photos": { told: ["22:30 Dinner at Kasama was great | at Kasama"], photos: ["19:05-20:10 lake"], right: [""] },
  "a lunch with the one a dinner is planned with": { told: ["20:30 Lunch with Grandma was so nice | with Grandma"], planned: [GRANDMA_AT_JOES], right: [""] },
  "a plan that is of one of two notes": {
    told: ["12:50 Lunch with Priya | with Priya", "13:20 Priya is such a good listener | with Priya"],
    planned: ["12:00-13:30 Lunch w/ Priya | The Blue Door, 1 Oak St, Chicago"],
    right: ["at The Blue Door (calendar); plan Lunch w/ Priya", ""],
  },
  "on the phone over dinner": { told: ["19:00 Talked to Grandma on the phone during dinner | with Grandma call"], planned: [GRANDMA_AT_JOES], right: [""] },
  "somebody who was to come, and only comes up": {
    told: ["23:10 The concert was amazing, Priya's favorite band | mentioned Priya"],
    planned: ["20:00-22:30 Concert with Priya Nair | The Blue Door, 1 Oak St, Chicago"],
    right: ["at The Blue Door (calendar); plan Concert with Priya Nair"],
  },
};

/** What fifty days written by somebody who did not know the rules had shown to be missing: for each of it days where it holds, and days that only look like it. */
const AS_PEOPLE_WRITE: Record<string, Day> = {
  // Written right there, and about being there.
  "a crowd at the zoo": { told: ["11:20 @zoo why is it so crowded here"], photos: ["10:30-12:20 zoo Mia, Theo"], right: ["at Lincoln Park Zoo (photos); with Mia (photos); with Theo (photos); photos 10:30"] },
  "this place": { told: ["14:05 This place is a maze"], photos: ["13:10-14:00 lake Dana"], right: ["with Dana Whitfield (photos); photos 13:10"] },
  "nobody but the gulls": { told: ["16:20 @lake Just me and the gulls"], photos: ["16:05 lake"], right: ["photos 16:05"] },
  "a parrot at the next table": { told: ["13:30 @joes There's a guy here with a parrot"], photos: ["13:00-13:40 joes"], right: ["at Joe's Diner (photos); photos 13:00"] },
  "news that came there": { told: ["15:00 @lake Got the job!!!"], photos: ["14:30-14:55 lake Omar"], right: ["ask photos 14:30"] },
  "a call that came there": { told: ["15:00 @lake Mom called, the tests came back fine | with Mom call"], photos: ["14:30-14:55 lake Omar"], right: [""] },
  "a reminder written there": { told: ["12:40 @zoo Note to self: call the dentist"], photos: ["12:10-12:50 zoo Theo"], right: [""] },
  "somebody who comes to the house": { told: ["16:00 The plumber is finally here"], photos: ["15:40-15:55 home Theo"], right: [""] },

  // More that people go out for, and what only sounds like it.
  "a calm lake": { told: ["18:40 Cold out there, but the lake was like glass"], photos: ["16:40-17:05 lake Lena"], right: ["with Lena Fischer (photos); photos 16:40"] },
  "some miles": { told: ["10:10 4 miles on the trail, saw two deer"], photos: ["08:50-09:00 lake"], right: ["photos 08:50"] },
  "third place": { told: ["22:40 Third place at trivia"], photos: ["19:40-21:45 bar Dana, Priya"], right: ["with Dana Whitfield (photos); with Priya Nair (photos); photos 19:40"] },
  "a cold river": { told: ["16:10 The river was freezing"], photos: ["13:00-14:30 lake Omar, Priya"], right: ["with Omar Haddad (photos); with Priya Nair (photos); photos 13:00"] },
  "a cabin": { told: ["16:00 Made it to the cabin"], photos: ["15:20-15:50 lake Lena, Theo"], right: ["with Lena Fischer (photos); with Theo (photos); photos 15:20"] },
  "catching up with somebody": { told: ["18:00 So nice catching up after all these years"], photos: ["15:05-15:50 joes Omar"], right: ["ask photos 15:05"] },
  "catching up on something": { told: ["16:00 Caught up on laundry"], photos: ["15:00-15:20 lake Omar"], right: [""] },
  "a drive for a sofa": { told: ["17:30 Drove 40 miles for a sofa"], photos: ["15:40-16:00 lake Theo"], right: [""] },
  "a quiz at school": { told: ["20:15 Theo aced his math quiz | mentioned Theo"], photos: ["18:50-19:30 lake Omar"], right: [""] },
  "a street called after the lake": { told: ["13:00 Traffic on Lake Shore Drive again"], photos: ["12:00-12:20 lake Theo"], right: [""] },
  "out of the woods": { told: ["12:00 Out of the woods finally, the fever broke"], photos: ["10:30-10:50 lake Theo"], right: [""] },
  "children who had fun": { told: ["20:50 Kids had a blast today"], photos: ["15:30-16:15 lake Theo, Mia, Dana"], right: ["ask photos 15:30"] },
  "a fun night": { told: ["22:30 Such a fun night"], photos: ["19:40-21:50 bar Dana, Priya"], right: ["with Dana Whitfield (photos); with Priya Nair (photos); photos 19:40"] },

  // Something said in passing does not put all of it on another day.
  "we should go again": { told: ["22:00 Great dinner, we should go again"], photos: ["19:05-20:10 joes Grandma"], right: ["at Joe's Diner (photos); with Grandma (photos); photos 19:05"] },
  "who pays next time": { told: ["13:20 Lunch w Omar, he's paying next time | with Omar"], photos: ["12:15-13:10 bar Omar, Sam Okafor"], right: ["with Sam Okafor (photos); photos 12:15"] },
  "what she is planning": { told: ["21:30 Dinner with Dana, she's planning a trip to Rome | with Dana"], photos: ["19:05-20:10 lake Dana, Lena"], right: ["with Lena Fischer (photos); photos 19:05"] },
  "without dessert": { told: ["21:00 Dinner at Joe's, skipped dessert | at Joe's Diner"], photos: ["19:05-20:10 joes Dana"], right: ["with Dana Whitfield (photos); photos 19:05"] },
  "without the lions": { told: ["15:00 Zoo with Theo, didn't get to see the lions | with Theo, at Lincoln Park Zoo"], photos: ["10:30-12:20 zoo Theo, Mia"], right: ["with Mia (photos); photos 10:30"] },
  "back on a weekday": { told: ["18:30 The museum was packed, I want to go back on a weekday"], photos: ["15:00-17:30 lake Theo"], right: ["with Theo (photos); photos 15:00"] },
  "can't wait to go back": { told: ["18:30 Best beach day, can't wait to go back"], photos: ["12:00-17:10 lake Theo, Mia"], right: ["with Theo (photos); with Mia (photos); photos 12:00"] },
  "next week": { told: ["13:00 Zoo with the kids, next week"], photos: ["10:30-12:20 zoo Theo, Mia"], right: [""] },
  "can't wait": { told: ["13:00 Zoo with the kids, can't wait"], photos: ["10:30-12:20 zoo Theo, Mia"], right: [""] },
  "skipped it": { told: ["21:00 Omar's party, skipped it | mentioned Omar"], photos: ["18:00-20:30 lake Dana"], right: [""] },
  "a party still being planned": { told: ["09:30 Planning Mia's party, so much to do | mentioned Mia"], photos: ["09:00-09:20 home Mia"], right: [""] },
  "wanted to go": { told: ["22:15 Wanted to go to the concert, ended up on the couch"], photos: ["19:00-20:30 lake Dana"], right: [""] },

  // Words with somebody.
  "a good talk": { told: ["22:30 Good talk with Lena tonight | with Lena"], photos: ["19:00-20:30 joes Lena, Dana"], right: ["ask photos 19:00"] },
  "a good talk, and nobody else there": { told: ["22:30 Good talk with Dad tonight | with Dad"], photos: ["19:00-20:30 joes Dad"], right: ["at Joe's Diner (photos); photos 19:00"] },
  "a talk over dinner": { told: ["22:30 Long talk with Lena over dinner | with Lena"], photos: ["19:00-20:30 joes Lena"], right: ["at Joe's Diner (photos); photos 19:00"] },
  "an argument about money": { told: ["20:00 Argued with Lena about money | with Lena"], photos: ["15:00-15:30 lake Lena, Theo"], right: [""] },

  // At the very edge of when a meal is eaten.
  "a dinner, and photos from a quarter past five": { told: ["22:05 Dinner was great"], photos: ["17:15-17:40 joes Dad"], right: ["ask photos 17:15"] },
  "an early dinner": { told: ["22:05 Early dinner, then a movie"], photos: ["17:15-17:40 joes Dad"], right: ["at Joe's Diner (photos); with Dad (photos); photos 17:15"] },
  "an early dinner, told right after": { told: ["18:20 Dinner was great"], photos: ["17:15-17:50 joes Dad"], right: ["at Joe's Diner (photos); with Dad (photos); photos 17:15"] },
  "a lunch, and photos from ten past eleven": { told: ["16:30 Lunch was good"], photos: ["11:05-11:20 joes Dad"], right: ["ask photos 11:05"] },

  // From morning to night, or not.
  "a wedding without names": {
    told: ["23:45 What a wedding. Danced till my feet quit"],
    photos: ["09:50 home Mia", "14:05-14:50 church Lena, Dana", "18:20-23:10 lake Lena, Dana, Omar"],
    right: ["with Lena Fischer (photos); with Dana Whitfield (photos); with Omar Haddad (photos); photos 14:05 18:20"],
  },
  "a birthday party, and a walk before": {
    told: ["22:00 Omar's birthday party was wild | mentioned Omar"],
    photos: ["13:00-13:30 lake Priya", "19:00-21:30 bar Omar, Priya"],
    right: ["with Omar Haddad (photos); with Priya Nair (photos); photos 19:00"],
  },

  // About somebody, with nothing that you did.
  "proud of her": { told: ["17:30 So proud of Mia today | with Mia unknown"], photos: ["10:00-11:25 church Mia, Grandma"], right: ["ask photos 10:00"] },
  "she is the best": { told: ["16:40 Dana is the best | with Dana unknown"], photos: ["12:10-13:20 lake Dana, Omar"], right: ["ask photos 12:10"] },
  "she just gets it": { told: ["13:20 Priya just gets it | with Priya unknown"], photos: ["12:30 lake Priya"], right: [""] },

  // People who have no names.
  "new neighbors": { told: ["19:00 Met the new neighbors, they seem nice"], photos: ["17:30-18:10 home Lena, new Ines Duarte"], right: ["ask photos 17:30"] },
  "new neighbors, and a photo of a child": { told: ["19:00 Met the new neighbors, they seem nice"], photos: ["17:30-18:10 home Theo"], right: [""] },
  "cake for everyone": {
    told: ["17:40 We shipped it!!! Cake for everyone | ate cake"],
    photos: ["16:30-17:10 work Priya, Omar, new Anneke Vos"],
    right: ["with Priya Nair (photos); with Omar Haddad (photos); photos 16:30; who is Anneke Vos"],
  },
  "a salad at the desk": { told: ["12:40 Sad desk salad | ate salad"], photos: ["12:05-12:20 work Omar"], right: [""] },
  "pancakes": { told: ["09:25 Pancakes!! Flour everywhere | ate pancakes"], photos: ["08:35-09:10 home Theo, Mia"], right: ["with Theo (photos); with Mia (photos); photos 08:35"] },

  // One drink, and a dish that is told of a while after.
  "one drink": { told: ["23:20 One drink turned into four"], photos: ["18:15-21:40 bar Omar, Dana"], right: ["with Omar Haddad (photos); with Dana Whitfield (photos); photos 18:15"] },
  "a beer": { told: ["20:20 Needed that beer | drank beer"], photos: ["17:45-18:30 bar Omar, Priya"], right: ["ask photos 17:45"] },
  "tacos, told a while after": { told: ["15:00 Those tacos, wow | ate tacos"], photos: ["12:40-13:20 bar Omar"], right: ["ask photos 12:40"] },
  "more water": { told: ["10:00 I should drink more water"], photos: ["08:30-08:50 lake Omar"], right: [""] },

  // Slips.
  "luch": { told: ["13:25 luch was decent"], photos: ["12:15-12:35 work Priya"], right: ["ask photos 12:15"] },
  "dinenr": { told: ["22:00 dinenr was great"], photos: ["19:05-20:10 lake Grandma"], right: ["with Grandma (photos); photos 19:05"] },
  "a bunch, which is no lunch": { told: ["13:25 A bunch of emails, nothing else"], photos: ["12:15-12:35 lake Priya"], right: [""] },
};

const LUNCH_AT_KASAMA = "12:00-13:00 Lunch with Omar | Kasama";
const CONCERT = "20:00-22:30 Concert with Priya Nair | The Blue Door, 1 Oak St, Chicago";
const DENTIST = "10:00-10:45 Dentist | Oak Street Dental, 12 Oak St, Chicago";
const MOVIE = "19:00-21:15 Movie with Lena | Music Box Theatre, 3733 N Southport Ave, Chicago";
const ZOO_WITH_KIDS = "10:00-12:00 Zoo w/ Priya + kids | Lincoln Park Zoo, 2001 N Clark St, Chicago";
const DANA_AND_OMAR = "19:00-21:30 Dana + Omar dinner | The Blue Door, 1 Oak St, Chicago";

/** The same for the calendar. */
const AS_PEOPLE_PLAN: Record<string, Day> = {
  // Titles in as few words as possible.
  "a lunch and a first name": { told: ["13:30 Good lunch"], planned: ["12:00-13:00 Lunch Dana"], right: ["ask Lunch Dana"] },
  "a call and what it is about": { told: ["18:10 That call took forever, but we figured it out"], planned: ["17:00-17:30 Omar call re: lease"], right: ["with Omar Haddad call (calendar); plan Omar call re: lease"] },
  "two names and a dinner": {
    told: ["22:00 We had such a nice dinner"],
    planned: [DANA_AND_OMAR],
    right: ["at The Blue Door (calendar); with Dana Whitfield (calendar); with Omar Haddad (calendar); plan Dana + Omar dinner"],
  },
  "somebody who is only in the title": { told: ["13:00 Lunch was good"], planned: ["12:00-13:00 Lunch, Omar out of office"], right: [""] },
  "something of somebody": { told: ["13:00 Lunch was good"], planned: ["12:00-13:00 Omar's lunch order"], right: [""] },

  // What was played or watched.
  "a game by its name": { told: ["22:30 Lost at Catan by one point | played Catan"], planned: ["19:30-22:00 Game night | Home | Omar Haddad, Priya Nair"], right: ["with Omar Haddad (calendar); with Priya Nair (calendar); plan Game night"] },
  "a film by its name": { told: ["22:50 Paddington 2 is perfect | watched Paddington 2"], planned: [MOVIE], right: ["ask Movie with Lena"] },
  "a film on the couch": { told: ["22:50 Heat with Lena on the couch | with Lena, watched Heat"], planned: [MOVIE], right: [""] },
  "a board game and a soccer game": { told: ["22:30 Lost at Catan again | played Catan"], planned: ["18:00-19:30 Theo's soccer game | Welles Park, 2333 W Sunnyside Ave, Chicago"], right: [""] },

  // Somebody who did not come, and what was missed.
  "a book club without one of them": {
    told: ["21:20 Book club got loud. Dana missed it all | mentioned Dana"],
    planned: ["19:00-21:00 Book club | Little Owl, 9 Elm St, Chicago | Priya Nair, Dana Whitfield"],
    right: ["at Little Owl (calendar); with Priya Nair (calendar); plan Book club"],
  },
  "a show alone after all": {
    told: ["22:20 Everyone bailed, so I did the comedy night alone. Recommend"],
    planned: ["20:00-21:30 Comedy night with Dana and Priya | The Laugh Cellar, 70 Elm St, Chicago"],
    right: ["at The Laugh Cellar new (calendar); plan Comedy night with Dana and Priya"],
  },
  "a tasting without one of them": {
    told: ["22:00 The wine tasting was fun, Omar couldn't make it | mentioned Omar"],
    planned: ["19:00-21:30 Wine tasting with Omar and Dana"],
    right: ["with Dana Whitfield (calendar); plan Wine tasting with Omar and Dana"],
  },
  "the start of a concert": { told: ["22:50 Missed the start of the concert but wow"], planned: [CONCERT], right: ["at The Blue Door (calendar); with Priya Nair (calendar); plan Concert with Priya Nair"] },
  "all of a concert": { told: ["22:50 Missed the concert, stuck at work"], planned: [CONCERT], right: [""] },
  "messages instead of chores": {
    told: ["11:30 Texted with Priya all morning instead of cleaning | with Priya message", "21:45 Dinner was lovely"],
    planned: ["18:30-20:30 Dinner with Priya | Joe's Diner, 5 Main St, Chicago"],
    right: ["", "ask Dinner with Priya"],
  },
  "pizza instead of it": { told: ["21:45 Pizza on the couch instead of dinner with Priya | ate pizza, mentioned Priya"], planned: ["18:30-20:30 Dinner with Priya | Joe's Diner, 5 Main St, Chicago"], right: [""] },

  // Shortly before it, and a while after.
  "on the way to it": { told: ["17:35 On my way to see Sam | with Sam?"], planned: ["18:00-19:30 Drinks w/ Sam Reyes | The Violet Hour, 1520 N Damen Ave, Chicago"], right: ["Sam is Sam Reyes; at The Violet Hour (calendar); plan Drinks w/ Sam Reyes"] },
  "a story she told": { told: ["21:10 Grandma told the one about the goat again | with Grandma"], planned: [GRANDMA_AT_JOES], right: ["at Joe's Diner (calendar); plan Dinner with Grandma"] },
  "the same person hours after": { told: ["16:30 Ran into Omar at the store | with Omar"], planned: [LUNCH_AT_KASAMA], right: [""] },
  "a meeting that ran over": { told: ["12:20 Meeting ran an hour over"], planned: ["10:00-11:00 Budget review | Work | Priya Nair, Omar Haddad"], right: ["ask Budget review"] },
  "a night that was long": { told: ["22:05 We closed the place down. Haven't laughed like that in months"], planned: [DANA_AND_OMAR], right: ["ask Dana + Omar dinner"] },
  "something else on your mind during a dinner": { told: ["19:40 We need a new dishwasher"], planned: [GRANDMA_AT_JOES], right: [""] },
  "a movie during a dinner that was planned": { told: ["20:40 We watched a movie"], planned: [GRANDMA_AT_JOES], right: [""] },
  "children who loved it": { told: ["13:10 Kids loved it, I'm wiped"], planned: [ZOO_WITH_KIDS], right: ["ask Zoo w/ Priya + kids"] },
  "children, hours after": { told: ["20:00 Kids are asleep, finally"], planned: [ZOO_WITH_KIDS], right: [""] },

  // Photos that were taken while it was on.
  "photos of a show": {
    told: ["22:50 Hadestown!!! I wept | watched Hadestown"],
    photos: ["19:10-22:25 bar Lena, Mia"],
    planned: ["19:30-22:15 Hadestown | Cadillac Palace, 151 W Randolph St, Chicago"],
    right: ["at Cadillac Palace new (calendar); with Lena Fischer (photos); with Mia (photos); photos 19:10; plan Hadestown"],
  },
  "photos of a dinner she told stories at": {
    told: ["21:10 Grandma told the one about the goat again | with Grandma"],
    photos: ["18:40-19:35 joes Grandma, Mom"],
    planned: [GRANDMA_AT_JOES],
    right: ["at Joe's Diner (photos); with Mom (photos); photos 18:40; plan Dinner with Grandma"],
  },
  "photos from home during an appointment": { told: ["11:30 Dentist was quick"], photos: ["10:10 home Theo"], planned: [DENTIST], right: ["at Oak Street Dental new (calendar); plan Dentist"] },
  "photos from somewhere else during a meeting": {
    told: ["16:30 Quarterly review took forever"],
    photos: ["14:00-14:10 lake Omar"],
    planned: ["13:00-15:00 Quarterly review | HQ, 200 W Adams St, Chicago"],
    right: ["at HQ new (calendar); plan Quarterly review"],
  },

  // What people say about an appointment, without calling it that.
  "no cavities": { told: ["11:15 No cavities!!"], planned: [DENTIST], right: ["at Oak Street Dental new (calendar); plan Dentist"] },
  "pupils": { told: ["13:25 They dilated my pupils, can't read a thing"], planned: ["12:30-13:00 Eye doctor | Clear Vision, 5 Elm St, Chicago"], right: ["at Clear Vision new (calendar); plan Eye doctor"] },
  "too short": { told: ["15:20 She cut it way too short"], planned: ["14:00-14:45 Haircut | Fringe Salon, 900 W Randolph St, Chicago"], right: ["at Fringe Salon new (calendar); plan Haircut"] },
  "a workout": { told: ["08:40 Good workout. Everything hurts"], planned: ["07:00-08:00 Gym w/ Sam Reyes | Lakeview Athletic, 55 Oak St, Chicago"], right: ["ask Gym w/ Sam Reyes"] },
  "new brakes": { told: ["12:30 New brakes, 800 bucks"], planned: ["09:00-10:00 Car service | Midas, 5 Elm St, Chicago"], right: ["at Midas new (calendar); plan Car service"] },
  "a tooth of somebody else": { told: ["11:00 Theo lost his first tooth!! | with Theo"], planned: [DENTIST], right: [""] },

  // One thing after the other, in a few words or without a stop.
  "a list of what was done": {
    told: ["18:40 DMV (2 hrs), lunch w Dana, nap | with Dana"],
    photos: ["12:40-13:30 joes Dana, Priya"],
    planned: ["09:00-10:00 DMV | DMV North, 5401 N Elston Ave, Chicago"],
    right: ["at DMV North new (calendar); at Joe's Diner (photos); with Priya Nair (photos); photos 12:40; plan DMV"],
  },
  "spoken in one go": {
    told: ["20:30 so I took the car in this morning and then worked from home and had lunch with Omar at Joe's and picked up the kids and we all had dinner at Grandma's | with Omar, at Joe's Diner, with Grandma"],
    photos: ["12:20-13:10 joes Omar, Priya", "18:30-19:40 bar Grandma, Mom, Theo"],
    right: ["with Priya Nair (photos); with Mom (photos); with Theo (photos); photos 12:20 18:30"],
  },
  "a long day told at night": {
    told: ["21:50 okay so today was a lot we dropped the kids at school and then I had the dentist which was fine no cavities and then I met Priya for lunch at the blue door and I got home around three and took a nap and then we made pizza with the kids | with Priya, at The Blue Door, ate pizza"],
    photos: ["12:30-13:20 blue Priya, Omar", "18:10-18:50 home Theo, Mia, Lena"],
    planned: [DENTIST],
    right: ["at Oak Street Dental new (calendar); with Omar Haddad (photos); with Theo (photos); with Mia (photos); with Lena Fischer (photos); photos 12:30 18:10; plan Dentist"],
  },
  "soccer, a lunch and a garage": {
    told: ["19:30 so this morning was soccer with Theo it was freezing and they lost but he was happy then we went to Joe's for lunch with Dad and in the afternoon I finally cleaned the garage | with Theo, at Joe's Diner, with Dad"],
    photos: ["09:10-10:20 lake Theo, Lena", "12:15-13:00 joes Theo, Dad, Mia"],
    right: ["with Lena Fischer (photos); with Mia (photos); photos 09:10 12:15"],
  },
};

const SCHOOL = "Maple Grove School, 22 Maple St, Chicago";

/** Whole sentences, by somebody who takes their time. */
const IN_WHOLE_SENTENCES: Record<string, Day> = {
  "parents over for dinner": { told: ["20:15 We had my parents over for dinner tonight and Dad brought the good wine. | with Dad, drank wine"], photos: ["18:20-19:50 home Mom, Dad, Lena"], right: ["with Mom (photos); with Lena Fischer (photos); photos 18:20"] },
  "the first game of the season": { told: ["21:40 Theo had his first soccer game of the season this morning, and he was so proud of his new shoes. | with Theo"], photos: ["09:20-10:30 lake Theo, Mia, Dad"], right: ["with Mia (photos); with Dad (photos); photos 09:20"] },
  "cleaning out the garage": { told: ["19:00 I spent most of the afternoon cleaning out the garage and found the old camera."], photos: ["14:10-14:20 home Theo"], right: [""] },
  "a play by another name": { told: ["22:10 The play was longer than I expected, but Priya loved it. | with Priya"], planned: ["19:30-21:45 The Crucible with Priya | Steppenwolf Theatre, 1650 N Halsted St, Chicago"], right: ["at Steppenwolf Theatre new (calendar); plan The Crucible with Priya"] },
  "a colleague": { told: ["13:45 Had a quick lunch with a colleague before the afternoon meetings."], photos: ["12:30-12:50 bar Omar"], right: ["with Omar Haddad (photos); photos 12:30"] },
  "a day off with one of them": { told: ["18:20 Took the day off and went to the aquarium with Mia. She could not stop talking about the jellyfish. | with Mia"], photos: ["11:00-13:40 lake Mia, Theo"], right: ["with Theo (photos); photos 11:00"] },
  "home with a cold": { told: ["21:00 Stayed home with a cold and slept most of the day."], photos: ["13:00-13:30 lake Lena, Theo"], right: [""] },
  "a film on the couch, and a dinner before that": { told: ["22:55 Watched Heat with Lena on the couch. Still perfect. | with Lena, watched Heat"], photos: ["18:10-18:45 joes Lena, Grandma"], right: [""] },
  "a film with her, and a dinner before that": { told: ["22:55 Watched Heat with Lena. Still perfect. | with Lena, watched Heat"], photos: ["18:10-18:45 joes Lena, Grandma"], right: [""] },
  "shopping with her, and a lunch before that": { told: ["18:00 Went shopping for curtains with Lena. | with Lena"], photos: ["12:10-12:45 joes Lena, Dana"], right: ["ask photos 12:10"] },
  "saw him today": { told: ["21:30 It was so good to finally see Omar today. | with Omar"], photos: ["14:00-15:10 lake Omar, Priya"], right: ["with Priya Nair (photos); photos 14:00"] },
  "dropped off at Grandma's": { told: ["16:00 Dropped the kids off at Grandma's and finally had an hour to myself. | with Grandma"], photos: ["14:00-14:20 bar Grandma, Theo, Mia"], right: ["ask photos 14:00"] },
  "a concert with friends": { told: ["22:45 Went to the concert with friends, and my ears are still ringing."], planned: [CONCERT], right: ["at The Blue Door (calendar); with Priya Nair (calendar); plan Concert with Priya Nair"] },
  "a concert with her sister": { told: ["22:45 Went to the concert with my sister, and my ears are still ringing."], planned: [CONCERT], right: ["at The Blue Door (calendar); plan Concert with Priya Nair"] },
  "baking": { told: ["19:45 The kids and I baked cookies all afternoon, and now the kitchen is a disaster. | ate cookies"], photos: ["15:10-16:30 home Theo, Mia"], right: ["with Theo (photos); with Mia (photos); photos 15:10"] },
  "the car is back": { told: ["17:30 Picked up the car from the shop. The new tires cost more than I thought."], planned: ["15:30-16:00 Pick up car | Midas, 5 Elm St, Chicago"], right: ["at Midas new (calendar); plan Pick up car"] },
  "a call over the laundry": { told: ["20:00 Had a long phone call with my sister while folding laundry."], photos: ["18:30-19:00 home Mia"], right: [""] },
  "an open house": {
    told: ["15:20 The open house at the school was crowded, but Theo got to show us his painting. | with Theo"],
    photos: ["13:50-14:30 church Theo, Lena"],
    planned: [`13:30-15:00 Open house | ${SCHOOL}`],
    right: ["at Maple Grove School new (calendar); with Lena Fischer (photos); photos 13:50; plan Open house"],
  },
  "everyone at the table": { told: ["21:15 Dinner at home was just soup and bread, but it was nice to have everyone at the table. | ate soup"], photos: ["18:30-18:45 home Theo, Mia, Lena"], right: ["with Theo (photos); with Mia (photos); with Lena Fischer (photos); photos 18:30"] },
  "a birthday at a bar": {
    told: ["23:00 Omar's birthday was at the Violet Hour this year, and he looked genuinely happy. | with Omar, at The Violet Hour"],
    photos: ["20:00-22:40 bar Omar, Dana, Priya"],
    planned: ["20:00-23:00 Omar's birthday drinks | The Violet Hour, 1520 N Damen Ave, Chicago"],
    right: ["with Dana Whitfield (photos); with Priya Nair (photos); photos 20:00; plan Omar's birthday drinks"],
  },
  "lunch alone after all": { told: ["13:10 Omar cancelled at the last minute, so I ate lunch alone at Little Owl. | mentioned Omar, at Little Owl"], planned: ["12:00-13:00 Lunch w/ Omar | Little Owl, 9 Elm St, Chicago"], right: [""] },
  "the library instead": {
    told: ["20:30 Swim lessons got moved to Thursday, so we went to the library instead."],
    photos: ["17:20-18:00 lake Theo, Mia"],
    planned: ["17:00-17:45 Theo swim lessons | Welles Park, 2333 W Sunnyside Ave, Chicago"],
    right: ["ask photos 17:20"],
  },
  "a dinner at home, and a stop before that": { told: ["20:40 Tacos at home with the kids | ate tacos"], photos: ["17:50-18:10 joes Theo, Mia"], right: [""] },
  "a restaurant, and then the couch": { told: ["22:00 Great dinner with Omar. Now on the couch with ice cream. | with Omar, ate ice cream"], photos: ["18:50-20:20 joes Omar, Priya"], right: ["at Joe's Diner (photos); with Priya Nair (photos); photos 18:50"] },
  "a film an hour ago": { told: ["23:40 Saw Dune with Lena. So loud. | with Lena, watched Dune"], photos: ["19:30-22:20 blue Lena, Omar"], right: ["ask photos 19:30"] },
  "fixing something with him, and the lake before that": { told: ["19:00 Fixed the sink with Dad. | with Dad"], photos: ["10:20-11:10 lake Dad, Theo"], right: [""] },
  "drinks with friends": { told: ["22:40 Drinks with friends. I needed that."], planned: ["20:00-22:00 Drinks with Dana | The Violet Hour, 1520 N Damen Ave, Chicago"], right: ["ask Drinks with Dana"] },
  "not the drinks that were planned": { told: ["22:40 Drinks with the neighbors on their porch."], planned: ["20:00-22:00 Drinks with Dana | The Violet Hour, 1520 N Damen Ave, Chicago"], right: [""] },
  "a concert that started late": { told: ["22:50 The concert was supposed to start at eight but they came on at nine. Worth it."], planned: [CONCERT], right: ["at The Blue Door (calendar); with Priya Nair (calendar); plan Concert with Priya Nair"] },
  "a concert they almost skipped": { told: ["22:45 We almost skipped the concert, but I'm so glad we went."], planned: [CONCERT], right: ["at The Blue Door (calendar); with Priya Nair (calendar); plan Concert with Priya Nair"] },
  // Whom a title is about, and who else was asked to come.
  "a dinner with her on her birthday": { told: ["22:30 Dinner with Dana for her birthday, and she cried when the cake came. | with Dana"], planned: ["19:00-21:30 Dana's birthday dinner | Kasama, 1001 N Winchester Ave, Chicago | Dana Whitfield, Omar Haddad"], right: ["at Kasama (calendar); plan Dana's birthday dinner"] },
  "a play that one of them is in": { told: ["15:50 Theo was a tree in the school play. Best tree I have ever seen. | with Theo"], planned: [`14:00-15:00 Theo: school play | ${SCHOOL} | Lena Fischer`], right: ["at Maple Grove School new (calendar); with Lena Fischer (calendar); plan Theo: school play"] },
  "a birthday that is hers": { told: ["22:30 Dana cried when the cake came. | with Dana"], planned: ["19:00-21:30 Dana's birthday dinner | Kasama, 1001 N Winchester Ave, Chicago | Dana Whitfield, Omar Haddad"], right: ["at Kasama (calendar); with Omar Haddad (calendar); plan Dana's birthday dinner"] },
  "a dinner that is nobody's": { told: ["22:00 Dinner with Dana was lovely. | with Dana"], planned: ["19:00-21:00 Dinner | Joe's Diner, 5 Elm St, Chicago | Dana Whitfield, Omar Haddad"], right: ["at Joe's Diner (calendar); plan Dinner"] },
};

/** Spoken, one thing after the other and hardly a stop. */
const SPOKEN: Record<string, Day> = {
  "a day from the start": {
    told: ["21:30 okay so I'm just gonna talk through the day um this morning I went to the gym then work was fine nothing special and then Lena and I took the kids to the park after school and we got ice cream and then dinner was leftovers | with Lena, ate ice cream"],
    photos: ["16:10-17:00 lake Lena, Theo, Mia"],
    right: ["with Theo (photos); with Mia (photos); photos 16:10"],
  },
  "a dinner with many": {
    told: ["22:20 so dinner at Joe's was really good we had the big table by the window Grandma told everyone about the wedding and Theo fell asleep on the bench and I think we stayed until like nine | at Joe's Diner, with Grandma, with Theo"],
    photos: ["18:40-20:50 joes Grandma, Theo, Mom, Lena"],
    right: ["with Mom (photos); with Lena Fischer (photos); photos 18:40"],
  },
  "on the way back": {
    told: ["19:10 I'm in the car on the way back from Milwaukee we saw the museum and had lunch by the water and Dana wants to come back in the spring | at Milwaukee, with Dana"],
    photos: ["11:30-12:40 milw1 Dana, Theo", "13:10-13:50 milw2 Dana"],
    right: ["with Theo (photos); photos 11:30 13:10"],
  },
  "laundry and a market": {
    told: ["20:45 today was mostly laundry and then I ran into Priya at the farmers market and we ended up getting coffee and talking for like an hour | with Priya, drank coffee"],
    photos: ["10:20-11:30 lake Priya, Theo"],
    right: ["with Theo (photos); photos 10:20"],
  },
  "a doctor and a pie": {
    told: ["18:00 note for today I took Grandma to the eye doctor and she needs new glasses and afterwards we got pie at Joe's and she told me about the farm again | with Grandma, at Joe's Diner, ate pie"],
    photos: ["14:20-15:00 joes Grandma"],
    planned: ["13:00-13:45 Grandma eye doctor | Clear Vision, 5 Elm St, Chicago"],
    right: ["at Clear Vision new (calendar); photos 14:20; plan Grandma eye doctor"],
  },
  "no yoga": {
    told: ["21:00 so I was going to go to yoga but I ended up just staying home and ordering Thai with Lena and we watched two episodes of The Bear | with Lena, watched The Bear"],
    photos: ["19:20-19:30 home Lena, Theo"],
    planned: ["18:00-19:00 Yoga w/ Priya | CorePower, 2 N State St, Chicago"],
    right: ["with Theo (photos); photos 19:20"],
  },
  "at his place": {
    told: ["22:00 we went over to Omar's place and he grilled and the kids were in the pool forever and Dana showed up late as usual | with Omar, with Dana"],
    photos: ["17:30-20:10 bar Omar, Theo, Mia, Dana, Priya"],
    right: ["with Theo (photos); with Mia (photos); with Priya Nair (photos); photos 17:30"],
  },
  "meetings": {
    told: ["19:30 work was long I had back to back meetings and then the budget review with Omar and Priya which actually went fine | with Omar, with Priya"],
    planned: ["15:00-16:00 Budget review | Work | Priya Nair, Omar Haddad"],
    right: ["plan Budget review"],
  },
  "not much": { told: ["20:10 not much today I did the groceries and cleaned and called Mom and she says hi | with Mom call"], photos: ["12:00-12:20 lake Theo"], right: [""] },
  "a recital and ice cream": {
    told: ["21:20 so Mia had her recital today and she was amazing and Grandma cried and then we all went to get ice cream and now everyone is in bed | with Mia, with Grandma, ate ice cream"],
    photos: ["15:10-16:20 church Mia, Grandma, Lena", "16:50-17:20 lake Mia, Theo, Grandma"],
    right: ["with Lena Fischer (photos); with Theo (photos); photos 15:10 16:50"],
  },
  "a movie night with popcorn": { told: ["22:30 movie night!!! popcorn everywhere | ate popcorn"], photos: ["19:20-20:00 home Theo, Mia, Lena"], right: ["with Theo (photos); with Mia (photos); with Lena Fischer (photos); photos 19:20"] },
  "a missed train": { told: ["12:10 overslept. missed the train. great start"], planned: ["09:00-09:30 Standup | Work | Priya Nair"], right: [""] },
  "a change of plans": { told: ["22:50 I was going to stay in but Lena got us tickets to the game and we had the best time | with Lena"], photos: ["19:10-21:50 lake Lena, Omar"], right: ["with Omar Haddad (photos); photos 19:10"] },
  "something that was meant to be": { told: ["21:00 we were supposed to go to the concert but the car wouldn't start"], planned: [CONCERT.replace("20:00-22:30", "18:00-20:30")], right: [""] },
};

/** What a third round of days, by somebody else again, was read wrongly for. */
const ONE_MORE_LOOK: Record<string, Day> = {
  // At the edge of a meal, whoever is in the photos may have been there and may not.
  "a breakfast that late": { told: ["12:20 Breakfast was great."], photos: ["10:40-10:55 lake Dana"], right: ["ask photos 10:40"] },
  "a lunch that late": { told: ["16:40 Good lunch today."], photos: ["14:50-15:05 joes Omar"], right: ["ask photos 14:50"] },
  "a lunch at one": { told: ["15:40 Good lunch today."], photos: ["13:05-13:30 joes Omar"], right: ["at Joe's Diner (photos); with Omar Haddad (photos); photos 13:05"] },
  "there was a show too": {
    told: ["21:10 we had pancakes at Joe's and later in the afternoon there was a puppet show at the church and Mia got to hold the dragon | at Joe's Diner, with Mia, ate pancakes"],
    photos: ["09:30-10:00 joes Mia, Lena", "14:30-15:20 church Mia, Dad"],
    right: ["with Lena Fischer (photos); with Dad (photos); photos 09:30 14:30"],
  },
  "a wedding in one breath": {
    told: ["23:55 home from the wedding, the vows were short and sweet and then dinner and dancing till my feet gave out and Omar gave a speech | with Omar"],
    photos: ["14:30-15:10 church Omar, Priya", "18:00-22:30 bar Omar, Priya, Dana"],
    right: ["with Priya Nair (photos); with Dana Whitfield (photos); photos 14:30 18:00"],
  },
  "a dinner, and something else at that time": { told: ["21:30 dinner was great"], planned: ["17:30-18:00 1:1 Omar Haddad", "19:00-21:00 Dinner Dana"], right: ["ask Dinner Dana"] },
  "a lunch with a short word in the calendar": { told: ["13:40 Lunch with Omar, he is moving | with Omar"], planned: ["12:30-13:30 Lunch w Omar at Kasama"], right: ["at Kasama (calendar); plan Lunch w Omar at Kasama"] },
  "said by the lake": { told: ["15:10 @lake a heron just stole somebody's sandwich"], photos: ["14:40-15:50 lake Dana, Theo"], right: ["with Dana Whitfield (photos); with Theo (photos); photos 14:40"] },
  "said at the zoo": { told: ["11:45 @zoo the otters are asleep in a pile"], photos: ["11:20-12:40 zoo Mom, Mia"], right: ["at Lincoln Park Zoo (photos); with Mom (photos); with Mia (photos); photos 11:20"] },
  "said at work": { told: ["11:45 @work the printer is on fire. not a joke"], photos: ["11:20-12:00 work Omar"], right: [""] },
  "what the kids wanted": {
    told: ["21:20 after school we drove over to the museum and the kids wanted to touch everything and Theo almost did | with Theo"],
    photos: ["15:30-16:40 lake Theo, Mia, Grandma"],
    right: ["with Mia (photos); with Grandma (photos); photos 15:30"],
  },
  "tacos with a coworker": { told: ["13:50 tacos w a coworker, messy but worth it | ate tacos"], planned: ["12:15-13:15 Lunch w Omar"], right: ["ask Lunch w Omar"] },
  "tacos with the team": { told: ["13:50 tacos w the team, messy but worth it | ate tacos"], planned: ["12:15-13:15 Lunch w Omar"], right: [""] },
  "a lunch that nobody calls one": { told: ["13:40 Best ramen in months | ate ramen"], planned: ["12:30-13:30 Lunch w Omar"], right: ["ask Lunch w Omar"] },
  "ramen for dinner": { told: ["20:30 Best ramen in months | ate ramen"], planned: ["12:30-13:30 Lunch w Omar"], right: [""] },
  "toast in bed": { told: ["19:40 Fever all day, in bed since this morning. Some toast at six. | ate toast"], planned: ["18:30-20:00 Dinner with Omar | Joe's Diner, 5 Main St, Chicago"], right: [""] },
  // The cake is in the words of both, and it was picked up before that.
  "a cake that somebody picked up": {
    told: ["17:40 Got Priya's cake, they spelled it wrong | mentioned Priya", "22:15 Priya laughed so hard at the cake | with Priya"],
    planned: ["17:00-17:30 Pick up Priya's cake | Rosebud Bakery, 9 Elm St, Chicago", "19:00-21:30 Priya's birthday dinner | Kasama | Priya Nair, Omar Haddad"],
    right: ["at Rosebud Bakery new (calendar); plan Pick up Priya's cake", "at Kasama (calendar); with Omar Haddad (calendar); plan Priya's birthday dinner"],
  },
  "good to catch up": { told: ["21:45 So good to catch up, we should do it more often"], planned: ["19:00-21:00 Drinks with Priya"], right: ["ask Drinks with Priya"] },
  "a lovely evening": { told: ["22:10 Tonight was so lovely."], planned: ["18:30-21:00 Dinner Mom and Dad"], right: ["ask Dinner Mom and Dad"] },
  "a review, and what one of them brought": {
    told: ["17:30 The budget review dragged on, Omar had a forty page spreadsheet and nobody understood it | with Omar"],
    planned: ["15:00-16:30 Budget review | Work | Omar Haddad, Priya Nair"],
    right: ["with Priya Nair (calendar); plan Budget review"],
  },
  "one of them came": { told: ["22:00 Omar came for dinner and stayed forever | with Omar"], planned: ["19:00-21:00 Dinner |  | Omar Haddad, Dana Whitfield"], right: ["plan Dinner"] },
  "two of them came": { told: ["22:00 Omar and Priya came for dinner and stayed forever | with Omar, with Priya"], planned: ["19:00-21:00 Dinner |  | Omar Haddad, Priya Nair, Dana Whitfield"], right: ["plan Dinner"] },
  "some fresh air": { told: ["19:10 Got out of the house for some fresh air, needed it"], photos: ["16:30 lake Omar"], right: ["ask photos 16:30"] },
  "somebody from school": { told: ["21:00 Ran into somebody from high school today, what a small world"], photos: ["17:30 bar new Jonas Weber"], right: ["ask photos 17:30"] },
  "somebody who fixes pianos": { told: ["20:15 Met a guy who restores pianos, we talked forever"], photos: ["16:00 lake new Jonas Weber"], right: ["ask photos 16:00"] },
  "wild kids": { told: ["20:50 The kids were bouncing off the walls today"], photos: ["15:30-16:15 lake Theo, Mia, Dana"], right: ["ask photos 15:30"] },
  "wild kids at home": { told: ["20:50 The kids were bouncing off the walls today"], photos: ["15:30-16:15 home Theo, Mia, Dana"], right: [""] },
  "somebody, and photos of somebody else": { told: ["20:15 Met a guy who restores pianos, we talked forever"], photos: ["16:00 lake Theo"], right: [""] },
};

/** One for each rule that no other day needs. */
const FOR_ONE_RULE: Record<string, Day> = {
  "a call about something they will do": { told: ["21:10 Called Omar, the camping trip is on | with Omar call"], photos: ["18:10-19:30 lake Dana, Theo"], right: [""] },
  "what somebody told on the phone": { told: ["21:10 Omar called, his birthday party was a disaster | with Omar call"], photos: ["18:10-19:30 lake Dana, Theo"], right: [""] },
  "what she did, told on the phone": { told: ["21:10 Mom called and she went to the aquarium with her book club | with Mom call"], photos: ["18:10-19:30 lake Dana, Theo"], right: [""] },
  "a call, and the zoo": { told: ["18:00 Called Omar, zoo with the kids, early dinner | with Omar call"], photos: ["13:00-15:00 zoo Theo, Mia"], right: ["at Lincoln Park Zoo (photos); with Theo (photos); with Mia (photos); photos 13:00"] },
  "a picnic, written there": { told: ["20:40 @lake Picnic with Dana | with Dana"], photos: ["18:30-19:10 lake Omar, Priya"], right: ["with Omar Haddad (photos); with Priya Nair (photos); photos 18:30"] },
  "a late lunch": { told: ["16:50 Late lunch, finally"], photos: ["14:50-15:10 joes Omar"], right: ["at Joe's Diner (photos); with Omar Haddad (photos); photos 14:50"] },
  "games and pizza": { told: ["22:00 games and pizza tonite | ate pizza"], photos: ["18:30-19:10 lake Dana, Omar"], right: ["with Dana Whitfield (photos); with Omar Haddad (photos); photos 18:30"] },
  "a cabin for July": { told: ["20:30 Booked the cabin for July, just me and Dana and the lake | with Dana"], photos: ["18:10-19:00 lake Dana, Omar"], right: [""] },
  "no zoo after all": { told: ["19:00 I was going to go to the zoo but I ended up answering mail all day"], photos: ["14:00-15:00 lake Dana"], right: [""] },
  "flights, and then dinner": { told: ["22:00 Booked flights to Denver, then dinner with Omar | with Omar"], photos: ["18:40-20:10 lake Omar, Priya"], right: ["with Priya Nair (photos); photos 18:40"] },
  "dinner at home, and a stop on the way": { told: ["20:40 Dinner at home with the kids"], photos: ["17:50-18:10 joes Theo, Mia"], right: [""] },
  "dinner, and then across town": { told: ["22:30 Dinner at Joe's with Lena | at Joe's Diner, with Lena"], photos: ["19:00-20:30 joes Lena", "21:00-21:20 kasama Lena, Omar"], right: ["photos 19:00"] },
  "one of two stayed away": {
    told: ["18:10 Omar bailed on tonight | mentioned Omar", "22:40 The concert was great anyway"],
    planned: ["20:00-22:30 Concert | The Blue Door, 1 Oak St, Chicago | Omar Haddad, Priya Nair"],
    right: ["", "at The Blue Door (calendar); with Priya Nair (calendar); plan Concert"],
  },
  "a concert that was cancelled with one of two": {
    told: ["22:40 Had to cancel the concert with Omar, way too tired | mentioned Omar"],
    planned: ["20:00-22:30 Concert | The Blue Door, 1 Oak St, Chicago | Omar Haddad, Priya Nair"],
    right: [""],
  },
  "teeth, hours after the dentist": { told: ["21:30 My teeth hurt from all that candy"], planned: ["09:00-09:45 Dentist | Oak Street Dental, 12 Oak St, Chicago"], right: [""] },
  "a night of something else": { told: ["22:00 What a night at the bowling alley"], planned: ["19:00-21:00 Drinks with Dana"], right: [""] },
  "a sandwich at the desk": { told: ["13:20 Sandwich at my desk, emails until three | ate a sandwich"], planned: ["12:15-13:15 Lunch w Omar"], right: [""] },
};

/** With a photo on the note itself that is in Immich too. That one is of it for sure, and says when and where it was. */
const BROUGHT_UP: Record<string, Day> = {
  "one of two could not come, all in one breath": {
    told: ["22:00 dinner with Dana was so nice and Omar couldn't make it because he was sick | with Dana, mentioned Omar"],
    planned: ["19:00-21:00 Dinner with Dana and Omar | The Blue Door, 1 Oak St, Chicago"],
    right: ["at The Blue Door (calendar); plan Dinner with Dana and Omar"],
  },
  "both of two could not come": {
    told: ["22:00 dinner was soup because Dana and Omar couldn't make it | mentioned Dana, mentioned Omar, ate soup"],
    planned: ["19:00-21:00 Dinner with Dana and Omar | The Blue Door, 1 Oak St, Chicago"],
    right: [""],
  },
  "somebody picked up, and something eaten together": { told: ["20:00 picked up Theo from school and we got tacos | with Theo, ate tacos"], photos: ["15:40-16:10 lake Theo, Mia"], right: ["with Mia (photos); photos 15:40"] },
  "somebody dropped off, and something eaten alone": { told: ["20:00 Dropped Theo off at soccer, grabbed a bagel | with Theo, ate bagel"], photos: ["15:40-16:10 lake Theo, Mia"], right: [""] },
  "somebody only picked up": { told: ["20:00 picked up Theo from school | with Theo"], photos: ["15:40-16:10 lake Theo, Mia"], right: [""] },
  "something eaten after an appointment": {
    told: ["20:00 Took Mom to the dentist, after that we had soup | with Mom, ate soup"],
    photos: ["11:30-12:10 joes Mom, Dad"],
    planned: ["10:00-11:00 Mom dentist | Oak Street Dental, 12 Oak St, Chicago"],
    right: ["at Oak Street Dental new (calendar); at Joe's Diner (photos); with Dad (photos); photos 11:30; plan Mom dentist"],
  },
  "something eaten after a lunch": { told: ["22:00 Lunch with Dana, then had pie | with Dana, ate pie"], photos: ["15:40-16:10 lake Dana, Omar"], right: ["with Omar Haddad (photos); photos 15:40"] },
  "lunch with one, coffee with another, and photos of the first": { told: ["22:00 Lunch with Dana, then coffee with Omar | with Dana, with Omar, drank coffee"], photos: ["16:00-16:20 lake Dana, Priya"], right: [""] },
  "something eaten after a dinner, and a photo from the morning": { told: ["22:00 Dinner with Dana, after that we had pie | with Dana, ate pie"], photos: ["10:40-11:10 lake Dana, Omar"], right: [""] },
  "lunch at work, with everyone": { told: ["13:10 Team lunch in the conference room"], photos: ["12:05-12:50 work Omar, Priya"], right: ["with Omar Haddad (photos); with Priya Nair (photos); photos 12:05"] },
  "lunch at work, and photos from home": { told: ["13:10 Team lunch in the conference room"], photos: ["12:05-12:50 home Omar"], right: [""] },
  "something eaten at work, whenever that was": { told: ["18:30 Donuts in the break room | ate donuts"], photos: ["10:05-10:20 work Omar"], right: [""] },
  "lunch with the team, somewhere else": { told: ["13:10 Team lunch at Joe's | at Joe's Diner"], photos: ["12:05-12:20 work Omar, Priya"], right: [""] },
  "a message instead of the call that was planned": { told: ["18:00 Texted Dad, he is busy until Sunday | with Dad message"], planned: ["17:00-17:30 Call Dad"], right: [""] },
  "something cooked, after something else": {
    told: ["21:30 The zoo was packed. Made lasagna with Dana | with Dana, ate lasagna"],
    photos: ["14:30-16:00 zoo Theo, Mia", "18:40-19:20 home Dana, Omar"],
    right: ["at Lincoln Park Zoo (photos); with Theo (photos); with Mia (photos); with Omar Haddad (photos); photos 14:30 18:40"],
  },
  "a wedding in one breath, with nobody named": {
    told: ["23:55 home from the wedding, the vows were short and sweet and then dinner and dancing till my feet gave out"],
    photos: ["15:05-15:40 church Omar, Dana", "18:30-22:10 bar Omar, Priya"],
    right: ["with Omar Haddad (photos); with Dana Whitfield (photos); with Priya Nair (photos); photos 15:05 18:30"],
  },
  "a call that was planned": { told: ["18:00 Called Dad about the car | with Dad call"], planned: ["17:00-17:30 Call Dad"], right: ["plan Call Dad"] },
};

const ON_THE_NOTE: Record<string, Day> = {
  "one from a dinner, with the others from there": { told: ["22:00 +19:20 Dinner was great"], photos: ["+19:20 lake Grandma", "19:05-20:10 lake Grandma, Lena"], right: ["with Grandma (photos); with Lena Fischer (photos); photos 19:20 19:05"] },
  "words that do not say what it was": { told: ["22:30 +17:05 What a sky!!"], photos: ["+17:05 lake", "16:50-17:20 lake Theo, Mia"], right: ["with Theo (photos); with Mia (photos); photos 17:05 16:50"] },
  "not a word": { told: ["22:30 +17:05"], photos: ["+17:05 joes Dana", "16:50-17:20 joes Dana, Lena"], right: ["at Joe's Diner (photos); with Dana Whitfield (photos); with Lena Fischer (photos); photos 17:05 16:50"] },
  "taken where nothing says where": { told: ["22:30 +17:05 What a sky!!"], photos: ["+17:05 nowhere", "16:50-17:20 nowhere Theo"], right: ["with Theo (photos); photos 17:05 16:50"] },
  "at the same spot in the morning, with somebody else": { told: ["22:30 +17:05 What a sky!!"], photos: ["+17:05 lake", "16:50-17:20 lake Theo", "11:00-11:30 lake Dana"], right: ["with Theo (photos); photos 17:05 16:50"] },
  "somewhere else right after": { told: ["22:30 +17:05 What a sky!!"], photos: ["+17:05 lake", "17:20-17:40 joes Omar"], right: ["photos 17:05"] },
  "something broken at home": { told: ["20:00 +08:10 The sink is leaking again"], photos: ["+08:10 home", "08:00-08:50 home Theo, Mia"], right: ["photos 08:10"] },
  "one of the children at home": { told: ["20:00 +08:10 First lost tooth!!"], photos: ["+08:10 home Theo", "08:00-08:50 home Theo, Mia"], right: ["with Theo (photos); photos 08:10"] },
  "breakfast at home": { told: ["21:00 +08:10 Pancakes!! | ate pancakes"], photos: ["+08:10 home", "08:00-08:50 home Theo, Mia"], right: ["with Theo (photos); with Mia (photos); photos 08:10 08:00"] },
  "something new at work": { told: ["18:30 +15:10 New standing desk!"], photos: ["+15:10 work", "15:00-15:20 work Omar"], right: ["photos 15:10"] },
  "pizza at work": { told: ["18:30 +12:20 Pizza for everyone! | ate pizza"], photos: ["+12:20 work", "12:05-12:50 work Omar, Priya"], right: ["with Omar Haddad (photos); with Priya Nair (photos); photos 12:20 12:05"] },
  "the second of three things": {
    told: ["22:00 +15:10 Breakfast with Mom. The zoo with the kids was a hit. Dinner at Joe's | with Mom, at Joe's Diner"],
    photos: ["+15:10 zoo Theo", "14:30-16:00 zoo Theo, Mia", "19:00-20:00 joes Grandma"],
    right: ["at Lincoln Park Zoo (photos); with Theo (photos); with Mia (photos); with Grandma (photos); photos 15:10 14:30 19:00"],
  },
  "the last of two, with others from before that": { told: ["22:00 +19:18 Worked on the car. Dinner was great"], photos: ["+19:18 joes Omar", "18:00-19:05 lake Dana", "19:10-20:10 joes Omar"], right: ["at Joe's Diner (photos); with Omar Haddad (photos); photos 19:18 19:10"] },
  "a dinner somewhere, with nothing else from there": { told: ["22:00 +19:20 Dinner was great"], photos: ["+19:20 joes Omar", "18:00-19:00 lake Dana"], right: ["at Joe's Diner (photos); with Omar Haddad (photos); photos 19:20"] },
  // The morning is taken for all that is said there.
  "the one that is not a book": { told: ["22:00 +17:05 Read all morning. The light was unreal | read Dune"], photos: ["+17:05 lake", "16:50-17:20 lake Theo"], right: ["with Theo (photos); photos 17:05 16:50"], now: ["photos 17:05"] },
  "a book, read there": { told: ["22:00 +17:05 Read for an hour by the water | read Dune"], photos: ["+17:05 lake", "16:50-17:20 lake Theo"], right: ["with Theo (photos); photos 17:05 16:50"] },
  "an appointment, written about another day": { told: ["- No cavities!!"], planned: ["10:00-11:00 Dentist | Dr. Patel, 5 Elm St, Chicago"], right: ["at Dr. Patel new (calendar); plan Dentist"] },
  "a dinner that was somewhere else than planned": { told: ["22:00 +19:40 Dinner was great"], photos: ["+19:40 zoo"], planned: [GRANDMA_AT_JOES], right: ["at Lincoln Park Zoo (photos); photos 19:40"] },
  "lunch, told after the dinner": {
    told: ["22:00 +12:40 Dinner at Joe's was fine, lunch was the highlight | at Joe's Diner"],
    photos: ["+12:40 lake Omar", "12:30-13:10 lake Omar, Dana", "19:00-19:40 joes Grandma"],
    right: ["with Grandma (photos); with Omar Haddad (photos); with Dana Whitfield (photos); photos 12:40 12:30 19:00"],
  },
  "two, from two places": {
    told: ["22:00 +11:20 +19:20 Such a full day"],
    photos: ["+11:20 zoo Theo", "+19:20 joes Grandma", "10:20-11:50 zoo Theo, Mia", "19:05-20:10 joes Grandma, Lena"],
    right: ["with Theo (photos); with Grandma (photos); with Mia (photos); with Lena Fischer (photos); photos 11:20 19:20 10:20 19:05"],
  },
  "on the second of two notes that are one": {
    told: ["12:50 Lunch with Omar ++ 21:30 +17:05 The light was unreal | with Omar"],
    photos: ["+17:05 lake", "16:50-17:20 lake Theo, Mia", "12:20-12:45 joes Omar"],
    right: ["at Joe's Diner (photos); with Theo (photos); with Mia (photos); photos 17:05 16:50 12:20"],
  },
  "one each on two notes about the same party": {
    told: ["16:10 +15:30 Grandma's cake was amazing | ate cake, mentioned Grandma", "18:00 +17:10 So many presents"],
    photos: ["+15:30 lake Grandma", "+17:10 lake Theo", "14:30-17:40 lake Grandma, Theo, Mia, Dana"],
    right: ["with Grandma (photos); with Theo (photos); with Mia (photos); with Dana Whitfield (photos); photos 15:30 14:30", "with Theo (photos); photos 17:10"],
  },
  "the same one on two notes": {
    told: ["20:00 +19:20 The cake!! | ate cake", "21:00 +19:20 Best birthday ever"],
    photos: ["+19:20 joes Grandma"],
    right: ["at Joe's Diner (photos); with Grandma (photos); photos 19:20", "at Joe's Diner (photos); with Grandma (photos); photos 19:20"],
  },
  "the others are of another note": {
    told: ["20:30 Dinner with Grandma at Joe's | with Grandma, at Joe's Diner", "22:00 +19:20 The pie!! | ate pie"],
    photos: ["+19:20 joes", "19:05-20:10 joes Grandma, Lena"],
    right: ["with Lena Fischer (photos); photos 19:05", "at Joe's Diner (photos); photos 19:20"],
  },
  "from the morning, on a note about the dinner": { told: ["19:30 @joes +08:30 Long day, finally dinner"], photos: ["+08:30 home Theo", "19:10-20:00 joes Dana"], right: ["at Joe's Diner (photos); with Theo (photos); with Dana Whitfield (photos); photos 08:30 19:10"] },
  "from home, on a note about a trip": {
    told: ["22:00 +09:10 Day trip to Milwaukee with Dana | at Milwaukee, with Dana"],
    photos: ["+09:10 home Theo", "12:00-12:40 milw1 Dana, Lena", "15:00-15:40 milw2 Dana"],
    right: ["with Theo (photos); with Lena Fischer (photos); photos 09:10 12:00 15:00"],
  },
  "from another place than the one that is named": { told: ["21:00 +16:10 Dinner at Joe's after all that | at Joe's Diner"], photos: ["+16:10 zoo Mia"], right: ["with Mia (photos); photos 16:10"] },
  "from another time than the one that is said": { told: ["21:00 +16:10 Dinner was just soup | ate soup"], photos: ["+16:10 zoo Mia", "15:30-16:20 zoo Mia, Theo"], right: ["with Mia (photos); photos 16:10"] },
  "from around the corner": { told: ["22:00 +18:40 Walked over to Joe's for dinner | at Joe's Diner"], photos: ["+18:40 nearjoes Omar", "18:30-18:45 nearjoes Omar, Dana"], right: ["with Omar Haddad (photos); with Dana Whitfield (photos); photos 18:40 18:30"] },
  "from before the couch": { told: ["22:00 +13:10 On the couch with a blanket, finally"], photos: ["+13:10 joes Omar"], right: ["with Omar Haddad (photos); photos 13:10"] },
  "right between two places": { told: ["22:00 +19:20 The cake!! | ate cake"], photos: ["+19:20 blue Dana"], right: ["with Dana Whitfield (photos); photos 19:20"] },
  "of somebody else than the one who is named": { told: ["22:00 +19:20 Dinner with Dana | with Dana"], photos: ["+19:20 lake Lena", "19:05-20:10 lake Lena, Omar"], right: ["with Lena Fischer (photos); with Omar Haddad (photos); photos 19:20 19:05"] },
  "of a film at home": { told: ["22:30 +20:10 Watched Dune with Omar | with Omar, watched Dune"], photos: ["+20:10 home", "20:00-20:40 home Omar, Lena"], right: ["with Lena Fischer (photos); photos 20:10 20:00"] },
  "of the bill": { told: ["22:00 +20:05 $84 for two, never again"], photos: ["+20:05 joes", "19:05-20:00 joes Dana"], right: ["at Joe's Diner (photos); with Dana Whitfield (photos); photos 20:05 19:05"] },
  "of whoever runs the place": { told: ["22:00 +20:05 Talked to the owner, she remembers us"], photos: ["+20:05 joes"], right: ["at Joe's Diner (photos); photos 20:05"] },
  "of new tires": { told: ["18:00 +11:20 New tires, $600"], photos: ["+11:20 bar", "11:10-11:30 bar"], right: ["photos 11:20 11:10"] },
  "of somebody asleep on the way home": { told: ["21:00 +18:40 Theo fell asleep in the car on the way back | with Theo unknown"], photos: ["+18:40 lake Theo", "17:00-18:45 lake Theo, Mia, Dana"], right: ["with Theo (photos); with Mia (photos); with Dana Whitfield (photos); photos 18:40 17:00"] },
  "of somebody the log does not know": { told: ["22:00 +19:20 Met Omar's new girlfriend | mentioned Omar"], photos: ["+19:20 lake new Rosa"], right: ["photos 19:20; who is Rosa"] },
  "that says which Sam": { told: ["22:00 +19:20 Dinner with Sam | with Sam?"], photos: ["+19:20 lake Sam Okafor"], right: ["Sam is Sam Okafor; photos 19:20"] },
  "of tickets for tomorrow": { told: ["13:00 +12:50 Got tickets for the concert tomorrow!!"], photos: ["+12:50 joes Omar"], right: ["with Omar Haddad (photos); photos 12:50"] },
  "instead of the gym": { told: ["21:00 +16:10 Skipped the gym, worth it"], photos: ["+16:10 bar Dana", "16:00-17:00 bar Dana, Lena"], right: ["with Dana Whitfield (photos); with Lena Fischer (photos); photos 16:10 16:00"] },
  "written the day after": { told: ["- +17:05 The light was unreal"], photos: ["+17:05 lake", "16:50-17:20 lake Theo, Mia"], right: ["with Theo (photos); with Mia (photos); photos 17:05 16:50"] },
  "after a call": { told: ["20:00 +19:50 Called Mom, she loved the tree | with Mom call"], photos: ["+19:50 home Theo"], right: ["with Theo (photos); photos 19:50"] },
  // Whoever is in these was not there.
  "of a screen": { told: ["20:00 +19:50 FaceTimed my parents | with Mom video"], photos: ["+19:50 home Mom, Dad"], right: ["photos 19:50"] },
  "of the news": { told: ["21:00 +20:30 Dana was on the news!! | mentioned Dana"], photos: ["+20:30 home Dana"], right: ["photos 20:30"] },
  "of an old photo": { told: ["15:30 +14:50 Found this old photo of Grandma and Mom | mentioned Grandma, mentioned Mom"], photos: ["+14:50 home Grandma, Mom"], right: ["photos 14:50"] },
  "of an old photo of somebody the log does not know": { told: ["15:30 +14:50 Found this old picture of Grandpa"], photos: ["+14:50 home new Walter"], right: ["photos 14:50"] },
  "of an album, with others of it": { told: ["18:00 +15:10 Went through the old photo albums"], photos: ["+15:10 lake Dana", "15:00-15:40 lake Dana, Lena"], right: ["photos 15:10 15:00"] },
  "of a yearbook": { told: ["15:00 +14:20 Found us in the yearbook lol"], photos: ["+14:20 joes Dana"], right: ["at Joe's Diner (photos); photos 14:20"] },
  "of a card": { told: ["18:00 +17:40 Got the sweetest card from the Okafors"], photos: ["+17:40 home Sam Okafor"], right: ["photos 17:40"] },
  "of prints that came": { told: ["18:00 +17:40 The wedding pictures finally came!"], photos: ["+17:40 home Dana, Omar"], right: ["photos 17:40"] },
  "of somebody who is missed": { told: ["19:30 +18:50 Miss her so much. Dinner was quiet"], photos: ["+18:50 home Grandma"], right: ["photos 18:50"] },
  "of somebody who died": { told: ["21:00 +08:30 Three years since Grandma passed away | mentioned Grandma"], photos: ["+08:30 home Grandma"], right: ["photos 08:30"] },
  "of somebody whose birthday it would be": { told: ["21:00 +19:00 She would have turned 90 today"], photos: ["+19:00 home Grandma"], right: ["photos 19:00"] },
  "of a screen, and who is on it": { told: ["21:30 +20:40 Took a picture of the screen, what a goal"], photos: ["+20:40 home Omar"], right: ["photos 20:40"] },
  "of a poster": { told: ["15:00 +11:20 A photo of the big poster, so we remember the name"], photos: ["+11:20 joes Dana"], right: ["at Joe's Diner (photos); photos 11:20"] },
  "alone, with a face in it": { told: ["21:00 +16:10 The zoo by myself, bliss"], photos: ["+16:10 zoo Mia"], right: ["at Lincoln Park Zoo (photos); photos 16:10"] },
  // And these were.
  "of whoever will be missed": { told: ["22:00 +19:20 Last night of camp, gonna miss them so much"], photos: ["+19:20 lake Dana, Omar"], right: ["with Dana Whitfield (photos); with Omar Haddad (photos); photos 19:20"] },
  "that turned out well": { told: ["22:00 +16:10 Got the best photo of Theo today | mentioned Theo"], photos: ["+16:10 lake Theo"], right: ["with Theo (photos); photos 16:10"] },
  "of somebody by a poster": { told: ["22:00 +16:10 Got a picture of Theo with the dinosaur poster | mentioned Theo"], photos: ["+16:10 lake Theo"], right: ["with Theo (photos); photos 16:10"] },
  "with the family, for a card": { told: ["22:00 +16:10 Family pictures for the Christmas card"], photos: ["+16:10 lake Theo, Mia"], right: ["with Theo (photos); with Mia (photos); photos 16:10"] },
  "of a card game": { told: ["22:30 +20:10 Card night"], photos: ["+20:10 lake Dana, Omar"], right: ["with Dana Whitfield (photos); with Omar Haddad (photos); photos 20:10"] },
  "alone, of a painting": { told: ["21:00 +11:10 Museum by myself, lovely | at Museum of Science"], photos: ["+11:10 lake", "10:50-12:00 lake Dana"], right: ["photos 11:10"] },
  // With something in the calendar.
  "while a plan was on, at that place": { told: ["23:40 +19:40 So good!!"], photos: ["+19:40 joes"], planned: [GRANDMA_AT_JOES], right: ["at Joe's Diner (photos); with Grandma (calendar); photos 19:40; plan Dinner with Grandma"] },
  "while an appointment was on": { told: ["22:00 +10:20 No cavities!!"], photos: ["+10:20 bar"], planned: ["10:00-11:00 Dentist | Dr. Patel, 5 Elm St, Chicago"], right: ["at Dr. Patel new (calendar); photos 10:20; plan Dentist"] },
  "at a concert, with only the name of the band in the calendar": {
    told: ["23:30 +20:40 What a concert!!"],
    photos: ["+20:40 bar"],
    planned: ["20:00-23:00 The Decemberists | Riviera, 4746 N Racine Ave, Chicago"],
    right: ["at Riviera new (calendar); photos 20:40; plan The Decemberists"],
  },
  "at a game, while there was something else to go to": { told: ["23:30 +20:40 What a game!!"], photos: ["+20:40 bar"], planned: ["20:00-23:00 Book club | Riviera, 4746 N Racine Ave, Chicago"], right: ["photos 20:40; ask Book club"] },
  "on a night out that may have been the concert": { told: ["23:30 +20:40 Such a fun night!!"], photos: ["+20:40 bar"], planned: ["20:00-23:00 The Decemberists | Riviera, 4746 N Racine Ave, Chicago"], right: ["photos 20:40; ask The Decemberists"] },
  "at a concert, an hour before the band": { told: ["23:30 +18:20 What a concert!!"], photos: ["+18:20 bar"], planned: ["20:00-23:00 The Decemberists | Riviera, 4746 N Racine Ave, Chicago"], right: ["photos 18:20; ask The Decemberists"] },
  "while a plan was on, somewhere else": { told: ["23:40 +19:40 So good!!"], photos: ["+19:40 zoo"], planned: [GRANDMA_AT_JOES], right: ["at Lincoln Park Zoo (photos); photos 19:40"] },
};

const run = (days: Record<string, Day>) => it.each(Object.entries(days))("%s", (_, day) => expect(read(day)).toEqual(day.now ?? day.right));

describe("photos that an entry is about", () => run(FROM_PHOTOS));
describe("several entries and several photos", () => run(SHARED_OUT));
describe("photos that may be of it", () => run(ASKED_ABOUT));
describe("photos that are not of it", () => run(NOT_OF_IT));
describe("a plan that was kept", () => run(FROM_CALENDAR));
describe("a plan that may have been kept", () => run(PLANS_ASKED_ABOUT));
describe("a plan that says nothing", () => run(NOT_AS_PLANNED));
describe("more photos", () => run(MORE_PHOTOS));
describe("more plans", () => run(MORE_PLANS));
describe("a note that tells of several things", () => run(SEVERAL_THINGS));
describe("still more days", () => run(STILL_MORE));
describe("things done together", () => run(DONE_TOGETHER));
describe("one rule each", () => run(ONE_RULE_EACH));
describe("the way people write", () => run(AS_PEOPLE_WRITE));
describe("the way people plan", () => run(AS_PEOPLE_PLAN));
describe("whole sentences", () => run(IN_WHOLE_SENTENCES));
describe("spoken", () => run(SPOKEN));
describe("one more look", () => run(ONE_MORE_LOOK));
describe("one for each rule", () => run(FOR_ONE_RULE));
describe("what thirty more days brought up", () => run(BROUGHT_UP));
describe("a photo on the note", () => run(ON_THE_NOTE));

/**
 * Days written by three others, who knew what is wanted and not how it is worked out. `right` is what they
 * had in mind and stays that way. Where the rules say something else, and that is accepted, it is in `now`.
 */
const BY_OTHERS = JSON.parse(readFileSync(new URL("./days-by-others.json", import.meta.url), "utf8")) as (Day & { name: string })[];
/** They did not have to say whether something comes from the photos or the calendar when it is in both. */
const factsIn = (found: string) => found.split("; ").map((fact) => fact.replace(/ \((?:photos|calendar)\)$/, "")).sort();
describe("days by others", () => {
  for (const day of BY_OTHERS) it(day.name, () => expect(read(day).map(factsIn)).toEqual((day.now ?? day.right).map(factsIn)));
});

/** The same with what you answered about the photos and plans, by entry and by their place in the list. */
const found = ({ told, photos = [], planned = [] }: Omit<Day, "right">, answers: Pick<Told, "its" | "notIts" | "notPlans">[] = []) =>
  whatElse(told.map((line, at) => ({ ...toldOf(line, photos), ...answers[at] })), photos.map(momentOf), planned.map(planOf), HOMES);
const inShort = (links: readonly { role: string; name: string }[] | undefined) => links?.map(({ role, name }) => `${role} ${name}`);

describe("what a yes adds", () => {
  const LUNCH = "15:30 Lunch at Kasama was good | at Kasama";

  it("is who the photos show, and that they were taken at the place that is named", () => {
    const [one] = found({ told: [LUNCH], photos: ["12:20-12:50 lake Dana, new Rosa"] });
    // Rosa is not in the log. Who she is has to be settled first.
    expect(one).toMatchObject({ moments: [], links: [], spots: [], ask: { moments: [0], links: [{ role: "with", id: "Dana Whitfield", medium: "in_person", from: "photos" }], spot: "Kasama" } });
  });

  it("is where it was, when only the photos say so", () => {
    const [one] = found({ told: ["15:30 Lunch with Omar | with Omar"], photos: ["12:20 joes Dana"] });
    expect(inShort(one?.ask?.links)).toEqual(["at Joe's Diner", "with Dana Whitfield"]);
    expect(one?.ask).toMatchObject({ spot: null });
  });

  it("says nothing about where a place is, next to another one or at home", () => {
    for (const where of ["blue", "home"]) {
      const [one] = found({ told: [LUNCH], photos: [`12:20-12:50 ${where} Dana`] });
      if (one?.ask) expect(one.ask).toMatchObject({ spot: null });
      expect(one?.spots).toEqual([]);
    }
  });

  it("is who and where a plan names", () => {
    const [one] = found({ told: ["22:00 Dinner was lovely"], planned: [GRANDMA_AT_JOES] });
    expect(one?.ask).toMatchObject({ plan: 0, links: [{ role: "at", id: "Joe's Diner", from: "calendar" }, { role: "with", id: "Grandma", medium: "in_person", from: "calendar" }] });
  });
});

describe("where a place is", () => {
  const spots = (told: string, ...photos: string[]) => found({ told: [told], photos })[0]?.spots;

  it("is known from photos when it was written right then, or right there", () => {
    expect(spots("12:30 Lunch at Kasama | at Kasama", "12:20-12:50 kasama Dana")).toEqual([{ place: "Kasama", moments: [0] }]);
    expect(spots("13:00 Lunch at Kasama | at Kasama", "12:20-12:50 kasama")).toEqual([{ place: "Kasama", moments: [0] }]);
    expect(spots("13:40 @kasama Lunch at Kasama | at Kasama", "12:20-12:50 kasama")).toEqual([{ place: "Kasama", moments: [0] }]);
  });

  it("is not, when it was written later, next to another place, or could be one of two", () => {
    expect(spots("13:40 Lunch at Kasama | at Kasama", "12:20-12:50 kasama Dana")).toEqual([]);
    expect(spots("12:30 Lunch at Kasama | at Kasama", "12:20-12:50 blue")).toEqual([]);
    expect(spots("12:30 Lunch at Kasama by the museum | at Kasama, at Museum of Science", "12:20-12:50 kasama")).toEqual([]);
    // One that is known stays where it is.
    expect(spots("12:30 Lunch at Joe's | at Joe's Diner", "12:20-12:50 joes")).toEqual([]);
  });
});

describe("where a place is, by a photo on the note", () => {
  const spots = (told: string, ...photos: string[]) => found({ told: [told], photos })[0]?.spots;

  it("is where that was taken, whenever the note was written", () => {
    expect(spots("22:00 +12:50 Kasama finally!! | at Kasama", "+12:50 kasama Dana", "12:40-13:50 kasama Dana, Lena")).toEqual([{ place: "Kasama", moments: [0, 1] }]);
    expect(spots("- +12:50 Kasama finally!! | at Kasama", "+12:50 kasama")).toEqual([{ place: "Kasama", moments: [0] }]);
  });

  it("is not, when it is from another time or right next to another place", () => {
    expect(spots("22:00 +12:50 Dinner at Kasama | at Kasama", "+12:50 kasama")).toEqual([]);
    expect(spots("22:00 +12:50 Lunch at Kasama | at Kasama", "+12:50 blue")).toEqual([]);
  });
});

describe("photos and plans you were asked about", () => {
  const LUNCH = "15:30 Lunch at Kasama was good | at Kasama";

  it("are of what you said, whatever its words", () => {
    const [sink, lunch] = found({ told: ["15:30 Fixed the sink", LUNCH], photos: ["12:20-12:50 lake Dana"] }, [{ its: [0] }]);
    expect(sink).toMatchObject({ moments: [0], links: [{ role: "with", id: "Dana Whitfield" }], ask: null });
    expect(lunch).toMatchObject({ moments: [], ask: null });
  });

  it("are not of what you said no to, but may be of something else", () => {
    const [lunch, walk] = found({ told: [LUNCH, "13:00 Walk in the park"], photos: ["12:20-12:50 lake Dana"] }, [{ notIts: [0] }]);
    expect(lunch).toMatchObject({ moments: [], ask: null });
    expect(walk).toMatchObject({ moments: [0], links: [{ role: "with", id: "Dana Whitfield" }] });
    expect(found({ told: [LUNCH], photos: ["12:20-12:50 lake Dana"] }, [{ notIts: [0] }])[0]).toMatchObject({ moments: [], ask: null });
    // Nor those that were taken on the way home from it.
    const [dinner] = found({ told: ["21:00 Dinner at Joe's | at Joe's Diner"], photos: ["19:00-20:00 joes Dana", "20:20 nearjoes Dana"] }, [{ notIts: [1] }]);
    expect(dinner).toMatchObject({ moments: [0] });
  });

  it("go with the thing that they fit best, of several that one note tells of", () => {
    const [day] = found({ told: ["- Brunch at Kasama, then the zoo | at Kasama, at Lincoln Park Zoo"], photos: ["15:00-16:00 zoo Dana"] }, [{ its: [0] }]);
    expect(day).toMatchObject({ moments: [0], links: [{ role: "with", id: "Dana Whitfield" }], ask: null });
  });

  it("are a plan it was not, which another may have been", () => {
    const told = ["22:00 Dinner was lovely", "22:10 Dinner with Grandma | with Grandma"];
    const [one, other] = found({ told, planned: [GRANDMA_AT_JOES] }, [{ notPlans: [0] }]);
    expect(one).toMatchObject({ plans: [], ask: null });
    expect(other).toMatchObject({ plans: [0], links: [{ role: "at", id: "Joe's Diner" }] });
    expect(found({ told: told.slice(0, 1), planned: [GRANDMA_AT_JOES] }, [{ notPlans: [0] }])[0]).toMatchObject({ plans: [], ask: null });
  });
});
