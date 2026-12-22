import type { ThingKind, ThingSummary } from "@clio/schema";
import { WITH } from "../assist/fromCalendar.ts";
import { norm, resolveName, words } from "../assist/match.ts";
import type { NamedThing } from "../things.ts";

/**
 * Which people and places in the log a calendar event names. A wrong name is
 * worse than a missing one, since it could end up as "last saw": a first name
 * only counts after "with", and one that fits two people counts for neither.
 */
export type Named = NamedThing & { data: Record<string, unknown> };

const MAX_PLACES = 4;

const AT = /(?:\bat\s|@)\s*(.+?)(?=\s+(?:with|w\/|for|on|in)\s|\s+w\/|\s*[([|:–—]|\s-\s|$)/i;

const summary = ({ id, kind, name }: NamedThing): ThingSummary => ({ id, kind, name });
const isCity = (thing: Named) => thing.data.category === "city";

/** The one thing a name stands for. A library in Austin is not Austin, so a town has to be named itself. */
function meant(mine: readonly Named[], kind: ThingKind, name: string): Named | null {
  const goesByIt = (thing: Named) => [thing.name, ...thing.aliases].some((other) => norm(other) === norm(name));
  const found = resolveName(mine.filter((thing) => !isCity(thing) || goesByIt(thing)), { kind, name, placeId: null }, undefined);
  return found.type === "known" ? found.thing : null;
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
  const people = present([
    ...(WITH.exec(event.title)?.[1] ?? "").split(/,|&|\+|\band\b/i).map((name) => meant(mine, "person", name)),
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
