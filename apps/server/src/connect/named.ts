import type { ThingKind, ThingSummary } from "@forget-me-not/schema";
import { isShortFor, norm, resolveName, words } from "../assist/match.ts";
import type { NamedThing } from "../things.ts";

/**
 * Which people and places in the log a calendar event names. A wrong name is
 * worse than a missing one, since it could end up as "last saw": a first name
 * only counts after "with" or in a title of few words ("Lunch Dana"), and one
 * that fits two people counts for neither.
 */
export type Named = NamedThing & { data: Record<string, unknown> };

const MAX_PLACES = 4;

/** The names after "with" in a title, known or not: "Lunch with Sam at Joe's" has "Sam". */
export const WITH = /(?:\bwith\s|\bw\/|\bw\s)\s*(.+?)(?=\s+(?:at|on|to|for|from|in|about|re)\s|\s*[@([|:–—]|\s-\s|$)/i;

/** What stands on its own behind a colon or a dash: "Dinner: Sam & Dana". */
const BEHIND = /(?::|\s[-–—])\s+(.+?)(?=\s*[@(|]|\s+(?:at|w\/?|with)\s|$)/i;
const eachOf = (names: string | undefined) => (names ?? "").split(/,|&|\+|\/|\band\b/i).map((name) => name.trim()).filter(Boolean);

/** What may stand next to names in a title of few words: "Lunch Dana", "Dana + Omar dinner", "Omar call re: lease". */
const DONE_WITH = new Set("breakfast brunch lunch dinner supper coffee tea drinks beers happy hour date night call phone zoom facetime video chat catch up catchup sync walk run hike gym workout tennis golf squash yoga movie game on".split(" "));
/** Where such a title goes on about something else. */
const GOES_ON = /\s*(?:\bre\b|\babout\b|\bfor\b|\bat\b|[@(|:–—]|\s-\s)(?!\d).*$/i;

const AT = /(?:\bat\s|@)\s*(.+?)(?=\s+(?:with|w\/?|for|on|in)\s|\s+w\/|\s*[([|:–—]|\s-\s|$)/i;

const summary = ({ id, kind, name }: NamedThing): ThingSummary => ({ id, kind, name });
const isCity = (thing: Named) => thing.data.category === "city";

/** The one thing a name stands for. A library in Austin is not Austin, so a town has to be named itself. */
function meant(mine: readonly Named[], kind: ThingKind, name: string): Named | null {
  const goesByIt = (thing: Named) => [thing.name, ...thing.aliases].some((other) => norm(other) === norm(name));
  const found = resolveName(mine.filter((thing) => !isCity(thing) || goesByIt(thing)), { kind, name, placeId: null }, undefined);
  if (found.type === "known") return found.thing;
  if (kind !== "person") return null;
  // "Sam R." is the one Sam whose last name begins that way.
  const [only, another] = mine.filter((thing) => thing.kind === kind && isShortFor(name, thing.name));
  return only && !another ? only : null;
}

/** Everyone in a title that is nothing but names and what is done together. Nobody when there is anything else in it, like "Omar out of office". */
function inFewWords(title: string, persons: readonly Named[]): Named[] {
  const said = title.replace(GOES_ON, "");
  if (/['’]s\b/i.test(said)) return [];
  const names = eachOf(said).map((part) => part.split(/\s+/).filter((word) => !DONE_WITH.has(word.toLowerCase()) && !/^[\d:.]+(?:am|pm)?$/i.test(word)).join(" ")).filter(Boolean);
  const found = names.map((name) => meant(persons, "person", name));
  return found.every((person) => person !== null) ? found : [];
}

/** Things whose whole name is in the words, the longest names first: in "Sam Okafor" there is no other Sam. */
function spelledOut(text: string, things: readonly Named[]): Named[] {
  const byName = new Map<string, Set<Named>>();
  for (const thing of things) {
    for (const name of [thing.name, ...thing.aliases]) {
      const key = words(name).join(" ");
      if (key) byName.set(key, (byName.get(key) ?? new Set()).add(thing));
    }
  }
  let left = ` ${words(text).join(" ")} `;
  const found: Named[] = [];
  for (const [name, those] of [...byName].sort((a, b) => b[0].length - a[0].length)) {
    if (!left.includes(` ${name} `)) continue;
    left = left.replaceAll(` ${name} `, " | ");
    const [only] = those;
    if (only && those.size === 1) found.push(only);
  }
  return found;
}

/** An address, a link or a meeting room is no name for a place. */
const NO_NAME = /^\d|:\/\/|@|\b(room|floor|suite|gate|terminal)\b/i;
const STATE = /^[A-Z]{2}( [\d-]+)?$/;

/** "The Blue Door" from "The Blue Door, 5 Elm St, Austin". Nothing for a town, which has its state right behind it. */
function nameInLocation(location: string | null): string | null {
  const [name, street, city] = (location ?? "").split(",").map((part) => part.trim());
  return name && street && city && !NO_NAME.test(name) && !STATE.test(street) && name.length <= 80 ? name : null;
}

export function namedIn(
  event: { title: string; location: string | null; others: readonly string[] },
  mine: readonly Named[],
): { places: ThingSummary[]; people: ThingSummary[]; newPlace: string | null } {
  const present = (things: (Named | null)[]) => [...new Set(things)].filter((thing) => thing !== null);
  const persons = mine.filter((thing) => thing.kind === "person");
  // Names and nothing else. "Dentist: cleaning" has none.
  const behind = eachOf(BEHIND.exec(event.title)?.[1]).map((name) => meant(mine, "person", name));
  const people = present([
    ...eachOf(WITH.exec(event.title)?.[1]).map((name) => meant(mine, "person", name)),
    ...(behind.includes(null) ? [] : behind),
    ...inFewWords(event.title, persons),
    ...spelledOut(event.title, persons),
    // The full name only. The calendar has these down for everyone who was sent the invitation.
    ...event.others.flatMap((name) => spelledOut(name, persons.filter((person) => norm(person.name) === norm(name)))),
  ]);

  // A location is "Joe's Diner, 123 Main St, Springfield": the name comes first, when it has one.
  const inLocation = present([event.location ? meant(mine, "place", event.location.split(",")[0] ?? "") : null]);
  const inTitle = present([meant(mine, "place", AT.exec(event.title)?.[1] ?? "")]);
  // Home and work are too ordinary as words to be taken for the place.
  const nearby = mine.filter((thing) => thing.kind === "place" && !isCity(thing) && thing.data.routine !== true);
  const places = [inLocation, inTitle, spelledOut(event.title, nearby)].find((found) => found.length > 0) ?? [];
  return {
    places: places.slice(0, MAX_PLACES).map(summary),
    people: people.map(summary),
    newPlace: places.length > 0 ? null : nameInLocation(event.location),
  };
}
