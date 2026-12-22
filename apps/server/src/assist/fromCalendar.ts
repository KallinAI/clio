import type { CheckedEntry, CheckedLink } from "@clio/schema";
import { BLANK, fromAfar, meant, type Named, namesOf } from "./fromPhotos.ts";
import { words } from "./match.ts";
import type { DayMaterial, PlannedEvent } from "./prompt.ts";

/**
 * What the day's calendar adds to a reply. The model is not told about the
 * calendar: a plan is not something that happened, and a small model makes
 * entries of it all the same. Which event an entry is about is worked out here,
 * from what the two have in common. The event then fills gaps and nothing else:
 * who was there and where it was, when you did not say. What you said goes first.
 */

/** Words in an event's title that do not say what it is. */
const SAYS_LITTLE = new Set([
  "a", "an", "and", "at", "by", "for", "from", "in", "my", "of", "on", "our", "re", "to", "w", "with",
  "morning", "afternoon", "evening", "night", "today", "tonight", "day", "time", "early", "late",
  "meeting", "meet", "appointment", "appt", "event", "session", "plan", "plans", "hold", "busy", "block", "reminder", "tentative",
]);

/** Lunch in the calendar is never the dinner you told about. */
const MEALS = new Map([["breakfast", "breakfast"], ["brunch", "brunch"], ["lunch", "lunch"], ["dinner", "dinner"], ["supper", "dinner"]]);
const TOGETHER = /\b(breakfast|brunch|lunch|dinner|supper|coffee|drinks)\b/i;
const CALL = /\b(call|phone)\b/i;
const VIDEO = /\b(zoom|facetime|skype|video|teams)\b/i;

/** Said anywhere in the day, it means that something went differently from what was planned. */
const NOT_AS_PLANNED =
  /\b(alone|by myself|on my own|solo|instead|cancel\w*|called off|fell through|no[- ]shows?|postpone\w*|reschedule\w*|skipped|missed|(did not|didn['’]?t) (go|come|make it|show|happen))\b/i;

/** The names after "with" in a title, known or not: "Lunch with Sam at Joe's" has "Sam". */
export const WITH = /(?:\bwith\s|\bw\/)\s*(.+?)(?=\s+(?:at|on|to|for|from|in|about|re)\s|\s*[@([|:–—]|\s-\s|$)/i;

/** "swimming", "swims" and "swim" count as one word, and so do "hiking" and "hike". */
function stem(word: string): string {
  const cut = word.replace(/(ing|ed|es|s|e)$/, "");
  return (cut.length >= 3 ? cut : word).replace(/([^aeiou])\1$/, "$1").replace(/i$/, "y");
}

/** What a text is about itself: "Concert after dinner" is about the concert. */
const itself = (text: string) => text.replace(/\b(after|before)\s+((the|a|an|my|our)\s+)?[\p{L}\p{N}'’]+/giu, " ");
const stems = (text: string) => new Set(words(itself(text)).map(stem));
const mealsIn = (text: string) => words(itself(text)).flatMap((word) => MEALS.get(word) ?? []);
const holds = (outer: string[], inner: string[]) => inner.length > 0 && inner.every((word) => outer.includes(word));
const linked = (entry: CheckedEntry, role: CheckedLink["role"]) => entry.links.filter((link) => link.role === role);

/** What an event is, apart from who and where: "lunch" for "Lunch with Sam at Joe's". Nothing for "Sam". */
function whatOf(event: PlannedEvent, material: DayMaterial): string[] {
  const known = (names: string[], things: readonly Named[]) => things.filter((thing) => names.includes(thing.name)).flatMap(namesOf);
  const names = new Set([...known(event.people, material.people), ...known(event.places, material.places), event.newPlace ?? ""].flatMap(words));
  return [...new Set(words(itself(event.title)).filter((word) => !SAYS_LITTLE.has(word) && !names.has(word) && !/^\d+$/.test(word)).map(stem))];
}

function samePeople(entry: CheckedEntry, event: PlannedEvent, material: DayMaterial): boolean {
  const planned = words(WITH.exec(event.title)?.[1] ?? "");
  return linked(entry, "with").some(
    (link) => meant(link.name, material.people).some((person) => event.people.includes(person.name)) || words(link.name).some((word) => planned.includes(word)),
  );
}

function samePlace(entry: CheckedEntry, event: PlannedEvent, material: DayMaterial): boolean {
  const planned = words(event.newPlace ?? "");
  return linked(entry, "at").some((link) => {
    const own = words(link.name);
    return meant(link.name, material.places).some((place) => event.places.includes(place.name)) || holds(planned, own) || holds(own, planned);
  });
}

/** Whether what you told rules it out: it was with someone else, somewhere else, another meal, or a call. */
function differs(entry: CheckedEntry, event: PlannedEvent, material: DayMaterial): boolean {
  const somewhere = event.places.length > 0 || event.newPlace !== null;
  if (linked(entry, "with").length > 0 && (event.people.length > 0 || WITH.test(event.title)) && !samePeople(entry, event, material)) return true;
  if (linked(entry, "at").length > 0 && somewhere && !samePlace(entry, event, material)) return true;
  const [mine, planned] = [mealsIn(entry.title), mealsIn(event.title)];
  if (mine.length > 0 && planned.length > 0 && !mine.some((meal) => planned.includes(meal))) return true;
  return fromAfar(entry) && (somewhere || planned.length > 0);
}

/** How much an entry and an event have in common. Nothing at all unless it is the same kind of thing. */
function inCommon(entry: CheckedEntry, event: PlannedEvent, material: DayMaterial): number {
  if (differs(entry, event, material)) return 0;
  const title = stems(entry.title);
  const rest = stems([entry.body ?? "", ...entry.links.flatMap((link) => [link.name, link.role, link.workMedium ?? "", link.medium ?? ""])].join("\n"));
  const what = whatOf(event, material);
  const same = what.reduce((sum, word) => sum + (title.has(word) ? 3 : rest.has(word) ? 1 : 0), 0);
  if (what.length > 0 && same === 0) return 0;
  return same + (samePeople(entry, event, material) ? 2 : 0) + (samePlace(entry, event, material) ? 2 : 0);
}

/** The one that stands out, or -1: with two lunches in the calendar, "lunch" could be either. */
function best(scores: readonly number[]): number {
  const top = Math.max(0, ...scores);
  return top > 0 && scores.filter((score) => score === top).length === 1 ? scores.indexOf(top) : -1;
}

/** Everything of a person's name that you mentioned anywhere is for the model to place, not for the calendar. */
const isMentioned = (thing: Named, said: ReadonlySet<string>) => namesOf(thing).flatMap(words).some((word) => said.has(word));

function howOf(entry: CheckedEntry, event: PlannedEvent): CheckedLink["medium"] {
  if (CALL.test(event.title)) return "call";
  if (VIDEO.test(event.title)) return "video";
  const there = event.places.length > 0 || event.newPlace !== null || linked(entry, "at").length > 0;
  // Otherwise it is asked, like for anyone.
  return there || TOGETHER.test(`${event.title} ${entry.title}`) ? "in_person" : null;
}

function fillIn(entry: CheckedEntry, event: PlannedEvent, material: DayMaterial, said: ReadonlySet<string>): CheckedEntry {
  // "Sam" could be two people, and the calendar has the full name.
  const links = entry.links.map((link): CheckedLink => {
    const could = link.role === "with" ? meant(link.name, material.people) : [];
    const planned = could.filter((person) => event.people.includes(person.name));
    return could.length > 1 && planned.length === 1 && planned[0] ? { ...link, name: planned[0].name, fromCalendar: true } : link;
  });
  // Something that is on all day, like a birthday or a trip, says nothing about who was at one thing in it.
  if (event.allDay) return { ...entry, links };
  if (linked(entry, "with").length === 0) {
    for (const person of material.people.filter((one) => event.people.includes(one.name) && !isMentioned(one, said))) {
      links.push({ ...BLANK, role: "with", name: person.name, medium: howOf(entry, event), fromCalendar: true });
    }
  }
  const place = event.places.length > 0 ? (event.places.length === 1 ? event.places[0] : null) : event.newPlace;
  if (place && linked(entry, "at").length === 0 && !fromAfar({ ...entry, links })) links.unshift({ ...BLANK, role: "at", name: place, fromCalendar: true });
  return { ...entry, links };
}

/** `told` is everything of the day that came from you. */
export function addFromCalendar(entries: readonly CheckedEntry[], material: DayMaterial, told: string): CheckedEntry[] {
  const said = new Set(words(told));
  const asPlanned = !NOT_AS_PLANNED.test(told);
  const scores = entries.map((entry) => material.events.map((event) => inCommon(entry, event, material)));
  return entries.map((entry, index) => {
    const at = best(scores[index] ?? []);
    const event = material.events[at];
    // Each has to be the other's best match.
    if (!event || best(scores.map((row) => row[at] ?? 0)) !== index) return { ...entry, events: [] };
    return { ...(asPlanned ? fillIn(entry, event, material, said) : entry), events: [at + 1] };
  });
}
