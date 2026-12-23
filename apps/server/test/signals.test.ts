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
 * "-" for one that was written on a later day, and "++" between two notes that are one entry.
 */
function toldOf(line: string): Told {
  const [said = "", links = ""] = line.split(/ ?\| /);
  const its = links === "" ? [] : links.split(", ").map(linkOf);
  return {
    notes: said.split(" ++ ").map((note) => {
      const [, clock = "", where, words = ""] = /^(\S+)(?: @(\w+))?(?: (.*))?$/.exec(note) ?? [];
      return { words, hour: clock === "-" ? null : hourOf(clock), spot: where ? (SPOTS[where] ?? null) : null };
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

/** "19:05-20:10 joes Grandma, Lena": when and where they were taken, and who is in them. */
function momentOf(line: string): Moment {
  const [, from = "", to = from, where = "", names = ""] = /^(\d+:\d\d)(?:-(\d+:\d\d))? (\w+)(?: (.*))?$/.exec(line) ?? [];
  const at = SPOTS[where] ?? null;
  const near = LOG.filter(({ data }) => at && data.category !== "city" && typeof data.latitude === "number" && Math.abs(data.latitude - at.latitude) < 0.0014 && Math.abs(Number(data.longitude) - at.longitude) < 0.0018);
  const isRoutine = near.some(({ data }) => data.routine === true);
  return {
    from: hourOf(from),
    to: hourOf(to),
    spot: at,
    town: where.startsWith("milw") ? "Milwaukee" : at ? "Chicago" : null,
    places: isRoutine ? [] : near.map(({ id, name }) => ({ id, name })),
    isRoutine,
    people: names === "" ? [] : names.split(", ").map(shownAs),
    count: 5,
  };
}

/** "18:00-20:00 Dinner with Grandma | Joe's Diner, 5 Elm St, Chicago | Omar Haddad": when, what, where and who else was invited. "all day" for one without a time. */
function planOf(line: string): Plan {
  const [, when = "", rest = ""] = /^(all day|\S+) (.*)$/.exec(line) ?? [];
  const [title = "", location = "", others = ""] = rest.split(" | ");
  const [from, to] = when === "all day" ? [null, null] : when.split("-").map(hourOf);
  const named = namedIn({ title, location: location || null, others: others === "" ? [] : others.split(", ") }, LOG);
  return { title, from: from ?? null, to: to ?? null, ...named, places: named.places.map(({ id, name }) => ({ id, name, spot: SPOTS[Object.keys(SPOTS).find((key) => LOG.find((thing) => thing.id === id)?.data.latitude === SPOTS[key]?.latitude) ?? ""] ?? null })) };
}

interface Day {
  told: string[];
  photos?: string[];
  planned?: string[];
  /** What is right for each of them, in order. */
  right: string[];
}

const HOMES = [SPOTS.home, SPOTS.work].filter((one) => one !== undefined);

/** What came of each entry: "with Grandma (photos)", "photos 19:05", "ask photos 19:05", "ask Dinner with Grandma", "Sam is Sam Reyes". */
function read({ told, photos = [], planned = [] }: Day): string[] {
  const [moments, plans] = [photos.map(momentOf), planned.map(planOf)];
  return whatElse(told.map(toldOf), moments, plans, HOMES).map(({ links, moments: its, plans: kept, named, faces, ask }) =>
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
  "a photo in Clio without words": { told: ["19:20 @lake"], photos: ["19:05-20:10 lake Grandma"], right: ["with Grandma (photos); photos 19:05"] },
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

const run = (days: Record<string, Day>) => it.each(Object.entries(days))("%s", (_, day) => expect(read(day)).toEqual(day.right));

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

/** The same with what you answered about the photos and plans, by entry and by their place in the list. */
const found = ({ told, photos = [], planned = [] }: Omit<Day, "right">, answers: Pick<Told, "its" | "notIts" | "notPlans">[] = []) =>
  whatElse(told.map((line, at) => ({ ...toldOf(line), ...answers[at] })), photos.map(momentOf), planned.map(planOf), HOMES);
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
