import type { ContactMedium, LinkRole, LinkSource } from "@clio/schema";
import { WITH } from "../connect/named.ts";
import { distance, type Point, SAME_SPOT_M } from "../connect/stops.ts";
import { plainTown } from "../connect/towns.ts";
import { literally, SMALL, words } from "./match.ts";
import { sentencesOf } from "./oldNoteRules.ts";

/**
 * Which of a day's photos an entry is about, and which plan, by rules alone: no
 * database, no network and no model. From photos an entry gets whoever they
 * show and the place they were taken at. A plan only says who was meant to be
 * there, so it counts when something else says that it was kept. What you said
 * goes first, always, and where it could be but need not, there is a question.
 *
 * One note often tells of several things in a row. So an entry is taken apart
 * into those first, and photos and plans are held against each of them.
 */

/** An entry of the day, with what matters for whether photos or a plan are about the same thing. */
export interface Told {
  /** What each of its notes says, when it was written, in hours of that day, and where. No hour for one that was written on another day. */
  notes: { words: string; hour: number | null; spot: Point | null }[];
  links: { role: LinkRole; id: string; name: string; medium?: ContactMedium | undefined; isTown?: boolean; spot?: Point | null }[];
  /** Names that fit several people or places, and who or what they could be. */
  open: { key: string; kind: "person" | "place"; could: string[] }[];
  /** What you said when you were asked: photos that are of it, photos that are not, and plans it was not. By their place in the list. */
  its?: readonly number[];
  notIts?: readonly number[];
  notPlans?: readonly number[];
}

/** Photos taken at one spot in one go. */
export interface Moment {
  /** In hours of that day. */
  from: number;
  to: number;
  spot: Point | null;
  town: string | null;
  /** Places of yours right there. None when it is home or work. */
  places: { id: string; name: string }[];
  /** At home or at work, where much happens in a day. */
  isRoutine: boolean;
  /** Everyone recognized. `id` is who that is in the log. Without one it still has to be asked, and `could` is who they may be. */
  people: { key: string; id: string | null; name: string; could: string[] }[];
  /** How many photos. */
  count: number;
}

/** Something in the calendar. Both ends are null when it is on all day. */
export interface Plan {
  title: string;
  from: number | null;
  to: number | null;
  places: { id: string; name: string; spot: Point | null }[];
  people: { id: string; name: string }[];
  /** The name of a place that is not in the log yet. */
  newPlace: string | null;
}

/** Who was there or where. Without an id it is a new place. */
export interface FoundLink {
  role: "with" | "at";
  id: string | null;
  name: string;
  medium?: ContactMedium;
  from: LinkSource;
}

/** What an entry gets, and what is to be asked about it. */
export interface Found {
  /** The photos and the plans it is about, by their place in the list. */
  moments: number[];
  plans: number[];
  /** Who was there and where, as far as the entry does not say so itself. */
  links: FoundLink[];
  /** Names that were open, and who or what they are. */
  named: { key: string; id: string }[];
  /** People in its photos the log does not know. */
  faces: Moment["people"];
  /** Places it names whose spot on the map is not known yet, and the photos that were taken there. */
  spots: { place: string; moments: number[] }[];
  /** Photos that may be of it, or a plan it may be, and what a yes adds. */
  ask: { moments: number[]; links: FoundLink[]; spot: string | null } | { plan: number; links: FoundLink[] } | null;
}

// ---------------------------------------------------------------------------
// What the words say
// ---------------------------------------------------------------------------

type Hours = [from: number, to: number];

/** Each meal, by what it is called, with the hours it is eaten in. */
const MEALS: [name: RegExp, ...Hours][] = [
  [/\bbreakfast\b/i, 5, 11],
  [/\bbrunch\b/i, 9, 15],
  [/\blunch\b/i, 11, 15.5],
  [/\b(?:dinner|supper)\b/i, 17, 23.5],
  [/\b(?:drinks|beers|cocktails|happy hour)\b/i, 15, 28],
];
/** A part of the day. A holiday is all of it. */
const PARTS: [name: RegExp, ...Hours][] = [
  [/\bmorning\b/i, 5, 12],
  [/\b(?:noon|midday)\b/i, 11, 14],
  [/\bafternoon\b/i, 12, 18.5],
  [/\b(?:evening|tonight|night out|(?:at|date|game|movie|pizza|taco|poker|trivia|quiz|karaoke|family|friday|saturday|sunday) night)\b/i, 16.5, 28],
  [/\b(?:thanksgiving|friendsgiving|christmas|xmas|easter|halloween|hanukkah|passover|new year['’]?s(?: eve| day)?|(?:4th|fourth) of july|(?:mother|father)['’]?s['’]? day|valentine['’]?s(?: day)?|trick[- ]or[- ]treat\w*)\b(?! (?:shopping|cards?|movies?|gifts?|presents?|list|music|songs?|cookies|sweater|vacation|break|is coming))/i, 5, 28],
];

const SPORTS = "tennis|pickleball|squash|badminton|ping[- ]pong|golf(?:ed|ing)?|basketball|soccer|volleyball|softball|baseball|frisbee|climb(?:ed|ing)|bouldering|yoga|surf(?:ed|ing)";
/** Something you go out for or do with others, so that photos of that time are likely photos of it. */
const OUTING = new RegExp(
  `\\b(?:${[
    "zoo|aquarium|library|park|playground|beach|pool|museum|gallery|exhibit(?:ion)?|garden|farm|pumpkin patch|festival|carnival|parade|fireworks|(?:the|state|county|street|book|art|craft) fair|(?:the|farmers['’]?|flea|street|night) market",
    "tour|sightseeing|picnic|potluck|barbecue|bbq|cookout|part(?:y|ies)|birthday|anniversary|housewarming|wedding|(?:baby|bridal) shower|reunion|graduation|recital|ceremony|baptism|funeral|thanksgiving|friendsgiving|halloween|trick[- ]or[- ]treat\\w*",
    "concert|gig|show|(?:a|the|school|['’]s) play|musical|opera|games?|(?:wine|beer|cheese|whiske?y|chocolate) tasting|match|tournament|practice|rehearsal|lessons?|hik(?:es?|ed|ing)|walk(?:ed|s|ing)?|stroll(?:ed)?|runs?|ran|\\d+ ?k|ride|rode|bik(?:ed|ing)|swim|swam|swimming|snowman|snowball|sled(?:ding)?|ski(?:ing|ed)?|skating|bowling|karaoke|dancing|kayak(?:ing)?|fishing|sailing|boat|camp(?:ing|ed)",
    SPORTS,
    "date night|playdate|sleepover|visit(?:ed)?|visitors|explor(?:ed|ing)|road trip|day trip|spent the (?:day|morning|afternoon|evening|weekend)|(?:came|stopped|dropped) (?:over|by)|hung out|hanging out|celebrat(?:ed|ing|ion)|opened presents|decorat(?:ed|ing)|pick(?:ed|ing) (?:apples|pumpkins|berries|strawberries|blueberries)",
  ].join("|")})\\b`,
  "i",
);
/** Things people say that only sound like an outing: "ran into Omar", "a grocery run". */
const FIGURE_OF_SPEECH =
  /\b(?:(?:grocery|coffee|food|school|store|beer|milk|dry|test) runs?|(?:run|runs|ran|running) (?:into|out|late|over|errands?|behind|low|down|through|away|up|off|a (?:bath|fever|temperature|report))|show(?:ed|s|ing)? (?:up|off|me|him|her|us|them)|no[- ]shows?|walk(?:ed|ing)? (?:out|in|away|(?:me|him|her|us|them) through)|(?:car|bus|train|uber|taxi|cab) ride|(?:doctor|vet|dentist|hospital)\S* visit|(?:tennis|golf|yoga|soccer|basketball|baseball|climbing|running|hiking|walking|ski|swim|bowling) (?:rackets?|clubs|elbow|shoes|boots|balls?|mats?|pants|gloves?|gear|bag|helmet|goggles|suit|tickets?|season))\b/giu;
/** Seen on television, unless it says where: "watched golf". */
const ON_TV = new RegExp(`\\bwatch(?:ed|ing) (?:\\S+ )?(?:${SPORTS})\\b`, "giu");
/** Not that day, not yet, or not at all: "booked tickets for the concert", "dinner with Omar tomorrow", "didn't go to the party". */
const NOT_THEN = /(?:^|\b(?:i|we|and|but) )(?:did not|didn['’]?t|could not|couldn['’]?t) (?:go|come|make it|get to)\b|\b(?:skipped|bailed|plan(?:ned|ning)|book(?:ed|ing)|bought tickets|tickets (?:for|to)|reservations?|invited|invitation|rsvp|looking forward|excited (?:for|about)|can['’]?t wait|tomorrow|next (?:week|weekend|month|year|summer|time|mon|tues|wednes|thurs|fri|satur|sun)\w*|should|want(?:s|ed)? to|wanna|need to|going to|gonna|remind(?:er)?)\b/i;
/** Bringing somebody somewhere. What they are in photos for is something else, unless it was right then. */
const ERRAND = /\b(?:took (?:\S+ ){1,3}to (?:school|daycare|ballet|practice|the (?:airport|station|doctor|dentist|vet))|dropp(?:ed|ing)(?! by)|pick(?:ed|ing) (?:\S+ ){0,3}up|drop-?off|pick-?up)\b/i;

const FAMILY = "kids?|children|family|boys|girls|husband|wife|baby";
const OTHERS = "friends?|neighbou?rs?|team|colleagues?|co-?workers?|cousins?|in-?laws|parents|folks|gang|crew|guys|ladies|group|class|brothers?|sisters?|son|daughter|nephews?|nieces?|aunt|uncle|girlfriend|boyfriend|partner|fianc[eé]e?|roommates?|everyone|everybody|people";
const withSome = (who: string) => new RegExp(`\\b(?:with|and) (?:(?:the|my|our|some|a|an|all|old|few|couple|of|two|three|four|whole)\\s+)*(?:${who})\\b`, "i");
/** Company without a name: "with the neighbors". Whoever was planned instead was not there. */
const [WITH_FAMILY, WITH_OTHERS] = [withSome(FAMILY), withSome(OTHERS)];

/** Words of being at home, where the photos of a meal may well be of something else. */
const AT_HOME = /\b(?:at home|stayed (?:in|home)|came (?:over|by)|stopped by|had (?:\S+ ){1,4}over|made|cooked|baked|grilled|leftovers?|take-?out|delivery|ordered in|couch|backyard|patio|porch|living room|kitchen|our place|my place)\b/i;
const STAYED_IN = /\b(?:at home|stayed (?:in|home)|couch|backyard|patio|porch|living room|kitchen|our place|my place)\b/i;
/** You were with whoever is named, and it is not only about them: "saw Omar", but not "Theo threw up". */
const TOGETHER_WITH = /(?:\b(?:with|and|saw|see|met|visit(?:ed)?|joined|hosted|took|came|stayed)\b|\bw\/|&|\bat \p{Lu}\p{L}*['’]s\b)/iu;
/** Words with somebody, and nothing you did together. */
const TALK = /\b(?:argu(?:ed|ing|ment)|fought|fight|talk(?:ed|s)?|spoke|calls?|called|text(?:ed)?|e-?mail(?:ed)?|messaged|chat(?:ted)?|zoom(?:ed)?|disagree\w*|mad|upset|annoyed|angry)\b/i;
/** "Just me and Lena" is two. */
const ALONE = /\b(?:alone|by myself|on my own|solo|just me(?!\s*(?:and|&|\+|,|with)))\b/i;
const WE = /\b(?:we|us|our|ours|together)\b/i;

/** What a text is about itself: "Concert after dinner" is about the concert. */
const itself = (text: string) => text.replace(/\b(?:after|before|about)\s+(?:(?:the|a|an|my|our)\s+)?[\p{L}\p{N}'’]+/giu, " ").replace(FIGURE_OF_SPEECH, " ").replace(ON_TV, " ");
const mealsIn = (text: string) => MEALS.flatMap(([name], at) => (name.test(itself(text)) ? [at] : []));
/** Between which hours it was, going by the words: by the meal, or else by the part of the day. None when they do not say. */
function hoursIn(text: string): Hours[] {
  const said = itself(text);
  const [meals, parts] = [MEALS, PARTS].map((all) => all.flatMap(([name, from, to]): Hours[] => (name.test(said) ? [[from, to]] : [])));
  return (meals?.length ? meals : parts) ?? [];
}

// ---------------------------------------------------------------------------
// The things an entry tells of
// ---------------------------------------------------------------------------

/** One of the things an entry tells of, with what is said about that one. */
interface Part {
  /** Which entry it is from. */
  entry: number;
  words: string;
  /** Without what is said of another day. */
  tells: string;
  /** A photo or a place, and not a word. */
  isBare: boolean;
  written: { hour: number; spot: Point | null }[];
  links: Told["links"];
  open: Told["open"];
  /** Everyone the entry names, with this or with something else it tells of. */
  everyone: string[];
  hours: Hours[];
  /** When it was, going by what is told before it and after it. */
  between: { from: number | null; to: number | null };
  /** When the next thing was that is told after it, as far as that says. */
  next: Hours[];
}

/** "Brunch with Priya, then the zoo": where something new may begin. */
const BETWEEN = /(?<=[,;:])\s+|\s+(?=(?:and |but |so )?(?:then|afterwards?|after that|later)\b)/i;
/** Neither a meal nor an outing, and yet a thing of its own. */
const OF_ITS_OWN = /\b(?:coffee (?:with|w\/|at)|errands|worked|(?:called|phoned|facetimed|skyped|zoomed|texted|messaged)|call with|on the phone)(?!\p{L})/iu;
const isOccasion = (text: string) => !NOT_THEN.test(text) && !/\bthere\b/i.test(text) && (OUTING.test(itself(text)) || hoursIn(text).length > 0 || OF_ITS_OWN.test(text));

/** What a note says, one thing after the other. What says no time and is no outing goes with what was said before it. */
function thingsIn(note: string): string[] {
  const parts: string[] = [];
  for (const piece of sentencesOf(note).flatMap((sentence) => sentence.split(BETWEEN))) {
    const last = parts.at(-1);
    if (last === undefined || (isOccasion(piece) && isOccasion(last))) parts.push(piece);
    else parts[parts.length - 1] = `${last} ${piece}`;
  }
  return parts;
}

/** How many words of a name a text has: "at Joe's" has one of "Joe's Diner". */
const sharedWith = (text: string, name: string) => words(name).filter((word) => !SMALL.has(word) && words(text).includes(word)).length;

function partsOf({ notes, links, open }: Told, entry: number): Part[] {
  const all = notes.flatMap((note) => {
    const its = note.words.trim() === "" ? [""] : thingsIn(note.words);
    const tells = its.map((one) => sentencesOf(one).filter((sentence) => !NOT_THEN.test(sentence)).join(" "));
    const hours = tells.map(hoursIn);
    return its.map((said, at) => ({
      entry,
      words: said,
      tells: tells[at] ?? "",
      isBare: said === "",
      written: note.hour === null ? [] : [{ hour: note.hour, spot: note.spot }],
      hours: hours[at] ?? [],
      between: {
        from: hours.slice(0, at).findLast((one) => one.length > 0)?.reduce((least, [from]) => Math.min(least, from), 48) ?? null,
        to: hours.slice(at + 1).find((one) => one.length > 0)?.reduce((most, [, to]) => Math.max(most, to), 0) ?? null,
      },
      next: hours.slice(at + 1).find((one) => one.length > 0) ?? [],
    }));
  });
  // A name goes with what it is said about, and with everything when it is not found, like "my brother" for Omar.
  const saying = (name: string) => {
    const shared = all.map(({ words: said }) => sharedWith(said, name));
    const most = Math.max(...shared);
    return shared.map((count) => count === most);
  };
  const [linksIn, openIn] = [links.map(({ name }) => saying(name)), open.map(({ key }) => saying(key))];
  const everyone = links.filter(({ role }) => role === "with").map(({ id }) => id);
  return all.map((part, at) => ({ ...part, everyone, links: links.filter((_, index) => linksIn[index]?.[at]), open: open.filter((_, index) => openIn[index]?.[at]) }));
}

const AFAR: readonly (ContactMedium | undefined)[] = ["call", "video", "message"];
const company = (part: Part) => part.links.filter(({ role }) => role === "with");
const inPerson = (part: Part) => company(part).filter(({ medium }) => !AFAR.includes(medium));
const placesOf = (part: Part) => part.links.filter(({ role, isTown }) => role === "at" && !isTown);
const has = ({ links }: Pick<Part, "links">, ...roles: LinkRole[]) => links.some(({ role }) => roles.includes(role));
/** Whoever or whatever an open name may mean. */
const couldBe = (part: Part, kind: "person" | "place") => part.open.filter((one) => one.kind === kind).flatMap(({ could }) => could);
/** Everyone it was with is on the phone or in a message, and no photo shows that. */
const isFromAfar = (part: Part) => company(part).length > 0 && inPerson(part).length === 0 && !has(part, "at", "ate", "drank");
const isOuting = (part: Part) => part.isBare || OUTING.test(itself(part.tells));
/** Something people take photos of: a meal, a game, an outing. A book, a call and a new tire are not. */
const mayHavePhotos = (part: Part) => isOuting(part) || mealsIn(part.tells).length > 0 || has(part, "ate", "drank", "played", "at");

// ---------------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------------

/** Written this long after the last photo, it is still about what was going on. */
const JUST_AFTER = 1;
/** And this long before the first: you say where you are, and then take one. */
const JUST_BEFORE = 0.25;
/** An outing is told of within this time. */
const SOON_AFTER = 2;
/** Farther than this from the place that is named, it was somewhere else altogether. */
const ELSEWHERE_M = 2000;
const TOWN_M = 40_000;

/** How sure it is that photos are of something: not, worth a question, by the time alone, by who or where, or because you said so. */
const [NO, MAYBE, BY_TIME, SURE, SAID] = [0, 1, 2, 3, 4] as const;
type Fit = typeof NO | typeof MAYBE | typeof BY_TIME | typeof SURE | typeof SAID;

/** How long after the photos it was written, in hours: 0 while they were taken, less than that before. Null when that is not known. */
function since({ written }: Part, { from, to }: Moment): number | null {
  const apart = written.map(({ hour }) => (hour < from ? hour - from : hour > to ? hour - to : 0));
  return apart.length === 0 ? null : apart.reduce((best, one) => (Math.abs(one) < Math.abs(best) ? one : best));
}

/** Everyone it names, with whoever an open name may mean. */
const namedBy = (part: Part) => [...inPerson(part).map(({ id }) => id), ...couldBe(part, "person")];
/** Whether somebody it names is in the photos. */
const isShown = (part: Part, { people }: Moment) => people.some(({ id }) => id !== null && namedBy(part).includes(id));
/** Whether they were taken at a place it names. */
const isAt = (part: Part, { places, spot }: Moment) =>
  places.some(({ id }) => placesOf(part).some((place) => place.id === id) || couldBe(part, "place").includes(id)) || placesOf(part).some((place) => spot && place.spot && distance(spot, place.spot) <= SAME_SPOT_M);
/** Whether they show somebody else than whoever it names. */
const showsAnother = (part: Part, { people }: Moment) => people.some(({ id, could }) => ![id, ...could].some((one) => one !== null && namedBy(part).includes(one)));

/** Whether photos were taken in a town: by its place on the map, or by its name. Null when that cannot be told. */
function isInTown({ spot, town }: Moment, its: Told["links"][number]): boolean | null {
  if (spot && its.spot) return distance(spot, its.spot) <= TOWN_M;
  return town === null ? null : plainTown(town) === plainTown(its.name);
}

/** "The zoo" is Lincoln Park Zoo when that is where the photos are from. */
const isThatSort = ({ tells }: Part, { places }: Moment) => places.some(({ name }) => words(tells).includes(words(name).at(-1) ?? ""));

function fitOf(part: Part, moment: Moment, homes: readonly Point[]): Fit {
  const { tells, hours, between, next, written, isBare } = part;
  const { spot, isRoutine, people } = moment;
  if (!isBare && tells === "") return NO;
  const isIn = ([from, to]: Hours) => moment.to >= from && moment.from <= to;
  const isThen = hours.some(isIn);
  if (isFromAfar(part) || (people.length > 0 && ALONE.test(tells)) || (hours.length > 0 && !isThen)) return NO;
  // You cannot have been in two places at once.
  if (written.some((note) => spot && note.spot && note.hour >= moment.from && note.hour <= moment.to && distance(note.spot, spot) > 2 * SAME_SPOT_M)) return NO;

  if (isAt(part, moment)) return SURE;
  const places = placesOf(part);
  const away = spot && places.length > 0 && places.every((place) => place.spot) ? Math.min(...places.map((place) => distance(spot, place.spot as Point))) : null;
  if (away !== null && away > ELSEWHERE_M) return NO;
  const towns = part.links.filter(({ role, isTown }) => role === "at" && isTown).map((town) => isInTown(moment, town));
  if (towns.length > 0 && towns.every((isIn) => isIn === false)) return NO;

  const after = since(part, moment);
  const isJustNow = after !== null && after >= -JUST_BEFORE && after <= JUST_AFTER;
  const shown = isShown(part, moment);
  const wasWrittenThere = written.some((note) => spot && note.spot && note.hour >= moment.from - 2 * JUST_BEFORE && note.hour <= moment.to + SOON_AFTER && distance(note.spot, spot) <= SAME_SPOT_M);
  // Written before the photos, it is about something earlier, unless they show the one it names, there and then.
  if (after !== null && after < -JUST_BEFORE && !((shown || wasWrittenThere) && after >= -SOON_AFTER)) return NO;
  const atHome = AT_HOME.test(tells) || WITH_FAMILY.test(tells);
  if (away !== null) return isJustNow || isThen ? MAYBE : NO;
  // Somebody it names, at some other time of the day, is no more than that.
  if (shown) return isJustNow || isThen || (!ERRAND.test(tells) && (atHome || !isRoutine) && (mayHavePhotos(part) || TOGETHER_WITH.test(tells))) ? SURE : NO;

  const outing = isOuting(part);
  const isWithSome = WITH_FAMILY.test(tells) || (WITH_OTHERS.test(tells) && !TALK.test(tells));
  const isKnown = people.some(({ id }) => id !== null);
  if (!mayHavePhotos(part) && !(isJustNow && (isWithSome || (isRoutine && STAYED_IN.test(tells)))) && !(isThen && WITH_FAMILY.test(tells))) {
    // Written right then and there, and it does not say what it is about.
    const isOfItself = has(part, "read", "watched", "listened") || ERRAND.test(tells);
    return !isRoutine && isKnown && !isOfItself && after !== null && Math.abs(after) <= JUST_BEFORE ? MAYBE : NO;
  }
  if (wasWrittenThere) return SURE;
  if (isRoutine && !atHome && !outing) {
    if (!isThen || people.length === 0 || WITH_OTHERS.test(tells)) return NO;
    return people.some(({ id }) => id !== null && part.everyone.includes(id)) ? BY_TIME : MAYBE;
  }
  // With somebody else than whoever is named. They were all there when it was written meanwhile, or straight after an outing.
  if (inPerson(part).length > 0 && showsAnother(part, moment) && !(isJustNow && (outing || (after ?? 0) <= 0))) return isJustNow || isThen ? MAYBE : NO;
  // The whole day was spent there, and that is not where you live.
  if (towns.some(Boolean) && hours.length === 0 && outing && !homes.some((home) => spot && distance(home, spot) <= TOWN_M)) return SURE;
  if (isJustNow || isThatSort(part, moment)) return SURE;
  if (places.length > 0) return isThen || outing ? MAYBE : NO;
  if (isThen) return BY_TIME;
  if (!outing) return NO;
  // Of "a tasting, then dinner" photos from the evening are of the dinner.
  if (after !== null && after <= SOON_AFTER && !next.some(isIn)) return BY_TIME;
  // Told in a row, it was after the brunch and before the dinner.
  const isBetween = moment.from >= (between.from ?? 0) && moment.to <= (between.to ?? 48);
  const isBound = (between.from !== null && between.to !== null) || ((between.from !== null || between.to !== null) && isWithSome && people.length > 0);
  return isBetween && isBound ? BY_TIME : MAYBE;
}

const isSameSpot = (a: Moment, b: Moment) => (a.spot && b.spot ? distance(a.spot, b.spot) <= SAME_SPOT_M : a.spot === b.spot);
/** On the way home from it, or for dessert around the corner: the same people, close by and right after or before. */
const goesOn = (a: Moment, b: Moment) =>
  !a.isRoutine && !b.isRoutine && a.spot !== null && b.spot !== null && distance(a.spot, b.spot) <= ELSEWHERE_M && Math.max(a.from - b.to, b.from - a.to) <= JUST_AFTER && a.people.some(({ key }) => b.people.some((other) => other.key === key));

/** How far photos are from what is said about the time, in hours. The nearest ones are most likely of it. */
function apartFrom(part: Part, moment: Moment): number {
  const middle = (moment.from + moment.to) / 2;
  const off = part.hours.map(([from, to]) => Math.abs(middle - (from + to) / 2));
  return (off.length > 0 ? Math.min(...off) : 0) + Math.abs(since(part, moment) ?? 0) / 4;
}

/** Which photos a part is about, which were taken on the way home from it, and which it may be about. */
interface Share {
  its: number[];
  after: number[];
  maybe: number[];
}

/** How well all photos fit all parts, with what you said about them. */
function fitsOf(told: readonly Told[], parts: readonly Part[], moments: readonly Moment[], homes: readonly Point[]): Fit[][] {
  const fits = parts.map((part) => moments.map((moment, at): Fit => (told[part.entry]?.notIts?.includes(at) ? NO : fitOf(part, moment, homes))));
  for (const [entry, { its = [] }] of told.entries()) {
    for (const at of its) {
      const mine = parts.flatMap((part, index) => (part.entry === entry ? [index] : []));
      // You were asked about the entry as a whole. It is the part of it that they fit best.
      const best = mine.reduce((one, other) => ((fits[other]?.[at] ?? NO) > (fits[one]?.[at] ?? NO) ? other : one), mine[0] ?? 0);
      for (const [index, row] of fits.entries()) row[at] = index === best ? SAID : NO;
    }
  }
  return fits;
}

/** The photos of each part. None is of two. */
function shareOut(told: readonly Told[], parts: readonly Part[], moments: readonly Moment[], homes: readonly Point[]): Share[] {
  const fits = fitsOf(told, parts, moments, homes);
  const owner = moments.map((moment, at) => {
    const best = Math.max(0, ...fits.map((row) => row[at] ?? NO));
    const could = parts.flatMap((part, index) => (best !== NO && fits[index]?.[at] === best ? [{ index, isThere: isAt(part, moment), shown: isShown(part, moment), saysWhen: part.hours.length > 0, apart: apartFrom(part, moment) }] : []));
    // Somebody may be around all day, a place is mostly for one thing.
    return could.sort((a, b) => Number(b.isThere) - Number(a.isThere) || Number(b.shown) - Number(a.shown) || Number(b.saysWhen) - Number(a.saysWhen) || a.apart - b.apart)[0]?.index ?? null;
  });
  const shares = parts.map((part, index): Share => {
    const near = (a: number, b: number) => apartFrom(part, moments[a] as Moment) - apartFrom(part, moments[b] as Moment) || (moments[b]?.count ?? 0) - (moments[a]?.count ?? 0);
    const having = (fit: Fit) => moments.flatMap((_, at) => (owner[at] === index && fits[index]?.[at] === fit ? [at] : [])).sort(near);
    const alike = (at: number, others: readonly number[]) => others.filter((other) => isSameSpot(moments[at] as Moment, moments[other] as Moment));
    const [said, sure, byTime, maybe] = [having(SAID), having(SURE), having(BY_TIME), having(MAYBE)];
    // A meal is had in one place, and so is whatever was at a place that is named.
    const [best] = [...said, ...sure];
    if (best !== undefined) return { its: [...said, ...(placesOf(part).length === 1 || mealsIn(part.tells).length === 1 ? alike(best, sure) : sure), ...alike(best, byTime)], after: [], maybe: [] };
    const [first] = byTime;
    if (first === undefined) return { its: [], after: [], maybe: maybe.slice(0, 1).flatMap((at) => alike(at, maybe)) };
    const there = alike(first, byTime);
    // Taken in two places at a time that both fit, there is no telling which.
    return there.length === byTime.length ? { its: there, after: [], maybe: [] } : { its: [], after: [], maybe: there };
  });
  for (const [at, moment] of moments.entries()) {
    if (shares.some(({ its }) => its.includes(at))) continue;
    const before = shares.find(({ its, after }, index) => !told[parts[index]?.entry ?? 0]?.notIts?.includes(at) && [...its, ...after].some((other) => goesOn(moments[other] as Moment, moment)));
    if (!before) continue;
    before.after.push(at);
    for (const share of shares) share.maybe = share.maybe.filter((other) => other !== at);
  }
  return shares;
}

// ---------------------------------------------------------------------------
// Plans
// ---------------------------------------------------------------------------

/** Words in the title of a plan that do not say what it is. */
const SAYS_LITTLE = new Set(
  "a an and at by for from in my of on our re to w with morning afternoon evening night today tonight day time early late meeting meet appointment appt event session plan plans hold busy block reminder tentative".split(" "),
);
const TOGETHER = /\b(?:breakfast|brunch|lunch|dinner|supper|coffee|drinks|date|party|birthday|game|concert|show|play|movie|film|walk|hike|gym|visit|club|class)\b|(?:\bat |@ ?)\p{Lu}\p{L}*['’]s\b/iu;
const CALL = /\b(?:call|phone)\b/i;
const VIDEO = /\b(?:zoom|facetime|skype|video|teams)\b/i;
/** Said of something planned, it did not happen that way. */
const NOT_AS_PLANNED =
  /\b(?:instead|cancel\w*|called off|bailed|backed out|too (?:tired|sick) (?:to|for)|fell through|no[- ]shows?|postpone\w*|reschedule\w*|skipped|missed|missing|(?:did not|didn['’]?t|could not|couldn['’]?t) (?:go|come|make it|show|happen)|(?:moved|pushed|bumped)\b[^.!?]*\b(?:next|tomorrow|later|another|(?:mon|tues|wednes|thurs|fri|satur|sun)day))\b/i;
/** "What a show" is about whatever was on. */
const WHATEVER = /\b(?:show|concert|gig|play|musical|opera|movie|film|game|match|party|class|lesson|appointment|meeting|event|performance)\b/i;

/** "swimming", "swims" and "swim" count as one word, and so do "hiking" and "hike". */
function stem(word: string): string {
  const cut = word.replace(/(ing|ed|es|s|e)$/, "");
  return (cut.length >= 3 ? cut : word).replace(/([^aeiou])\1$/, "$1").replace(/i$/, "y");
}
/** What everybody does on any day. That there was a dinner does not say that it was the one with Grandma. */
const EVERYDAY = new Set("breakfast brunch lunch dinner supper coffee drink tea food call phone walk run work gym kid home school".split(" ").map(stem));
const holds = (outer: readonly string[], inner: readonly string[]) => inner.length > 0 && inner.every((word) => outer.includes(word));

/** What a plan is, apart from who and where: "lunch" for "Lunch with Sam at Joe's". Nothing for "Sam". */
function whatOf({ title, people, places, newPlace }: Plan): string[] {
  const names = new Set([...people.map(({ name }) => name), ...places.map(({ name }) => name), newPlace ?? "", WITH.exec(title)?.[1] ?? ""].flatMap(words));
  return [...new Set(words(itself(title)).filter((word) => !SAYS_LITTLE.has(word) && !names.has(word) && !/^\d+$/.test(word)).map(stem))];
}

const isSomewhere = ({ places, newPlace }: Plan) => places.length > 0 || newPlace !== null;

function samePeople(part: Part, plan: Plan): boolean {
  const planned = words(WITH.exec(plan.title)?.[1] ?? "");
  const could = couldBe(part, "person");
  return inPerson(part).some(({ id, name }) => plan.people.some((person) => person.id === id) || words(name).some((word) => planned.includes(word))) || plan.people.some(({ id }) => could.includes(id));
}

function samePlace(part: Part, plan: Plan): boolean {
  const planned = words(plan.newPlace ?? "");
  const could = couldBe(part, "place");
  return placesOf(part).some(({ id, name }) => plan.places.some((place) => place.id === id) || holds(planned, words(name)) || holds(words(name), planned)) || plan.places.some(({ id }) => could.includes(id));
}

/** Whether it was written while a plan was on, or not long after. */
const wasOn = ({ from, to }: Plan, hour: number) => from !== null && to !== null && hour >= from - JUST_BEFORE && hour <= to + JUST_AFTER;
const isWrittenAt = ({ written }: Part, plan: Plan) => written.some(({ hour, spot }) => spot && wasOn(plan, hour) && plan.places.some((place) => place.spot && distance(place.spot, spot) <= SAME_SPOT_M));

/** Whether what you told rules a plan out: it was with someone else, somewhere else, another meal, or a call. */
function differs(part: Part, plan: Plan): boolean {
  const { words: said, written } = part;
  if (written.length > 0 && plan.from !== null && written.every(({ hour }) => hour < (plan.from ?? 0) - 2 * JUST_BEFORE)) return true;
  if (plan.people.length > 0 || WITH.test(plan.title)) {
    const names = inPerson(part).length + couldBe(part, "person").length;
    if (names > 0 ? !samePeople(part, plan) : ALONE.test(said) || WITH_OTHERS.test(said)) return true;
  }
  if (isSomewhere(plan) && (AT_HOME.test(said) || (placesOf(part).length > 0 && !samePlace(part, plan)))) return true;
  const [mine, planned] = [mealsIn(said), mealsIn(plan.title)];
  if (mine.length > 0 && planned.length > 0 && !mine.some((meal) => planned.includes(meal))) return true;
  return isFromAfar(part) && (isSomewhere(plan) || planned.length > 0);
}

/** Whether something you said that day says that a plan came to nothing: "Grandma cancelled tonight". */
function wasCalledOff(plan: Plan, told: readonly Told[]): boolean {
  const names = new Set([...plan.people.flatMap(({ name }) => words(name)), ...whatOf(plan)]);
  return told.some(({ notes }) => notes.some((note) => sentencesOf(note.words).some((sentence) => NOT_AS_PLANNED.test(sentence) && words(sentence).some((word) => names.has(word) || names.has(stem(word))))));
}

/** What a part of an entry and a plan have in common. */
interface Common {
  score: number;
  /** What that is: words of both, or who, where and when. */
  by: string[];
  /** Something that does not happen every day. */
  isTheThing: boolean;
}

function inCommon(part: Part, plan: Plan): Common | null {
  if (plan.from === null || part.isBare !== (part.words === "") || differs(part, plan)) return null;
  const said = new Set(words(itself([part.words, ...part.links.map(({ name }) => name)].join("\n"))).map(stem));
  const what = whatOf(plan);
  const same = what.filter((word) => said.has(word));
  const [who, where] = [samePeople(part, plan), samePlace(part, plan)];
  const score = same.length * 3 + (who ? 2 : 0) + (where ? 2 : 0);
  if (same.length > 0) return { score, by: same, isTheThing: same.some((word) => !EVERYDAY.has(word)) };
  const isOn = part.written.some(({ hour }) => wasOn(plan, hour));
  // Nothing in common but the time, and who or where.
  if (who || where || isWrittenAt(part, plan)) return isOn || part.written.length === 0 || what.length === 0 ? { score: Math.max(score, 2), by: ["then"], isTheThing: false } : null;
  const isThen = isOn || part.hours.some(([from, to]) => (plan.to ?? 0) >= from && (plan.from ?? 48) <= to);
  if (what.length === 0) return isThen && mealsIn(part.words).length > 0 ? { score: 1, by: ["then"], isTheThing: false } : null;
  return isOn && WHATEVER.test(part.words) && mealsIn(plan.title).length === 0 ? { score: 1, by: ["then"], isTheThing: false } : null;
}

/** Which part of which entry each plan is, by its place among the parts. Nothing where two would do: with two lunches in the calendar, "lunch" could be either. */
function kept(parts: readonly Part[], plans: readonly Plan[], told: readonly Told[]): { at: number; part: number; common: Common }[] {
  const all = plans.flatMap((plan, at) => (wasCalledOff(plan, told) ? [] : parts.flatMap((one, part) => {
    const common = told[one.entry]?.notPlans?.includes(at) ? null : inCommon(one, plan);
    return common ? [{ at, part, common }] : [];
  })));
  return all.filter(({ at, part, common }) => {
    const isAsGood = all.filter((other) => other.at === at && other.part !== part && other.common.score >= common.score);
    // Two things one entry tells of are no two answers. The first will do.
    if (isAsGood.some((other) => other.common.score > common.score || parts[other.part]?.entry !== parts[part]?.entry || other.part < part)) return false;
    return !all.some((other) => other.part === part && other.at !== at && other.common.score >= common.score && other.common.by.some((word) => common.by.includes(word)));
  });
}

/** How you were with somebody, going by the plan. Null when it does not say. */
function mediumOf(part: Part, plan: Plan): ContactMedium | null {
  if (CALL.test(plan.title)) return "call";
  if (VIDEO.test(plan.title)) return "video";
  return isSomewhere(plan) || placesOf(part).length > 0 || TOGETHER.test(`${plan.title}\n${part.words}`) || OUTING.test(itself(plan.title)) ? "in_person" : null;
}

const comesUp = ({ notes }: Told, name: string) => words(name).some((word) => notes.some((note) => new RegExp(`(?<![\\p{L}\\p{N}])${literally(word)}(?![\\p{L}\\p{N}])`, "iu").test(note.words)));

// ---------------------------------------------------------------------------
// Both together
// ---------------------------------------------------------------------------

const unique = <T>(all: readonly T[], keyOf: (one: T) => string) => all.filter((one, at) => all.findIndex((other) => keyOf(other) === keyOf(one)) === at);

const saysWhere = (part: Part) => placesOf(part).length > 0 || couldBe(part, "place").length > 0;

/** Who photos show and where they were taken, and what of that a part gets when they are of it. */
function shownIn(part: Part, mine: readonly Moment[]): { known: { id: string; name: string }[]; faces: Moment["people"]; where: Moment["places"]; links: FoundLink[] } {
  const people = unique(mine.flatMap((moment) => moment.people), ({ id, key }) => id ?? key);
  const known = people.flatMap(({ id, name }) => (id === null ? [] : [{ id, name }]));
  const where = unique(mine.flatMap((moment) => moment.places), ({ id }) => id);
  const [place, another] = where;
  const at: FoundLink[] = !saysWhere(part) && place && !another ? [{ role: "at", ...place, from: "photos" }] : [];
  return { known, faces: people.filter(({ id }) => id === null), where, links: [...at, ...known.map(({ id, name }): FoundLink => ({ role: "with", id, name, medium: "in_person", from: "photos" }))] };
}

/** Whether it was written right then and there, and not at home an hour later. */
const isFromThere = (part: Part, moment: Moment) => Math.abs(since(part, moment) ?? 48) <= JUST_BEFORE || part.written.some(({ spot }) => spot && moment.spot && distance(spot, moment.spot) <= SAME_SPOT_M);

/** The one place a part names, when photos of it are the first to say where that is. Next to another place of yours or at home they are no proof of that. */
function unplaced(part: Part, mine: readonly Moment[]): string | null {
  const [only, another] = placesOf(part);
  return only && !another && !only.spot && mine.length > 0 && mine.every(({ spot, isRoutine, places }) => spot && !isRoutine && places.length === 0) ? only.id : null;
}

/** What the photos and plans of a day add to each of its entries. `homes` is where you live and work. */
export function whatElse(told: readonly Told[], moments: readonly Moment[], plans: readonly Plan[], homes: readonly Point[] = []): Found[] {
  const parts = told.flatMap(partsOf);
  const shares = shareOut(told, parts, moments, homes);
  const planned = kept(parts, plans, told);
  const allDay = plans.filter(({ from }) => from === null).flatMap(({ people }) => people.map(({ id }) => id));

  return told.map((entry, index): Found => {
    const found: Found = { moments: [], plans: [], links: [], named: [], faces: [], spots: [], ask: null };
    const isNew = (link: FoundLink) =>
      !entry.links.some(({ role, id, medium }) => role === link.role && id === link.id && (role === "at" || (medium ?? "unknown") !== "unknown" || link.from === "calendar")) &&
      !found.named.some(({ id }) => id === link.id) &&
      !found.links.some(({ role, id, name }) => role === link.role && id === link.id && name === link.name);
    const add = (links: readonly FoundLink[]) => {
      for (const link of links) if (isNew(link)) found.links.push(link);
    };
    /** Whether that says who an open name is. */
    const settle = (part: Pick<Part, "open">, kind: "person" | "place", ids: readonly string[]) => {
      const before = found.named.length;
      for (const { key, could } of part.open.filter((name) => name.kind === kind && !found.named.some((other) => other.key === name.key))) {
        const [only, another] = unique(could.filter((id) => ids.includes(id)), String);
        if (only && !another) found.named.push({ key, id: only });
      }
      return found.named.length > before;
    };

    for (const [at, part] of parts.entries()) {
      if (part.entry !== index) continue;
      const { its = [], after = [] } = shares[at] ?? {};
      const mine = [...its, ...after].sort((a, b) => a - b).flatMap((moment) => moments[moment] ?? []);
      found.moments.push(...its, ...after);
      const { known, faces, where, links } = shownIn(part, mine);
      settle(part, "person", known.map(({ id }) => id));
      settle(part, "place", where.map(({ id }) => id));
      add(links);
      found.faces.push(...faces);
      const taken = its.flatMap((moment) => moments[moment] ?? []);
      const spot = unplaced(part, taken);
      if (spot && taken.some((moment) => isFromThere(part, moment))) found.spots.push({ place: spot, moments: its });

      for (const { at: which, common } of planned.filter((one) => one.part === at)) {
        const plan = plans[which] as Plan;
        const isShown = known.some(({ id }) => plan.people.some((person) => person.id === id));
        const isElsewhere = mine.some(({ spot }) => spot && plan.places.length > 0 && plan.places.every((its) => its.spot && distance(its.spot, spot) > SAME_SPOT_M));
        const medium = mediumOf(part, plan);
        const adds: FoundLink[] = [];
        if (!saysWhere(part) && !isElsewhere && where.length !== 1) {
          const [its, other] = plan.places;
          if (its && !other) adds.push({ role: "at", id: its.id, name: its.name, from: "calendar" });
          else if (!its && plan.newPlace) adds.push({ role: "at", id: null, name: plan.newPlace, from: "calendar" });
        }
        // What a photo shows goes before what was planned, and so does everyone you name.
        if (company(part).length === 0 && couldBe(part, "person").length === 0 && known.length === 0 && medium) {
          for (const { id, name } of plan.people) if (!comesUp(entry, name)) adds.push({ role: "with", id, name, medium, from: "calendar" });
        }
        const isSame = samePeople(part, plan) || samePlace(part, plan) || isShown || mine.some((moment) => moment.places.some(({ id }) => plan.places.some((its) => its.id === id)));
        if (common.isTheThing || isSame || isWrittenAt(part, plan) || (plan.people.length > 0 && WE.test(part.words))) {
          const settled = [settle(part, "person", plan.people.map(({ id }) => id)), settle(part, "place", plan.places.map(({ id }) => id))];
          add(adds);
          if (isSame || adds.length > 0 || settled.some(Boolean)) found.plans.push(which);
        } else if (adds.length > 0) found.ask ??= { plan: which, links: adds };
      }
    }
    // Something that is on all day, like a visit, says nothing about one thing in it but who "Sam" is.
    settle(entry, "person", allDay);

    for (const [at, part] of parts.entries()) {
      const maybe = [...(shares[at]?.maybe ?? [])].sort((a, b) => a - b);
      const mine = maybe.flatMap((moment) => moments[moment] ?? []);
      const isMissing = mine.some(({ people }) => people.some(({ id }) => id === null || ![...entry.links, ...found.links].some((link) => link.role === "with" && link.id === id)));
      if (part.entry !== index || !isMissing) continue;
      found.ask = { moments: maybe, links: shownIn(part, mine).links.filter(isNew), spot: unplaced(part, mine) };
      break;
    }
    found.moments.sort((a, b) => a - b);
    found.plans.sort((a, b) => a - b);
    found.faces = unique(found.faces, ({ key }) => key);
    found.links.sort((a, b) => Number(a.role === "with") - Number(b.role === "with"));
    return found;
  });
}
