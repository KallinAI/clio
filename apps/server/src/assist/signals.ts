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
  isHome: boolean;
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
  places: { id: string; name: string; spot: Point | null; isRoutine: boolean }[];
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

/** Each meal with one letter left out, or two of them swapped: "luch", "dinenr". */
const SLIPS = new Map(
  ["breakfast", "brunch", "lunch", "dinner"].flatMap((meal) =>
    [...meal].flatMap((letter, at) => [meal.slice(0, at) + meal.slice(at + 1), meal.slice(0, at) + (meal[at + 1] ?? "") + letter + meal.slice(at + 2)].map((slip): [string, string] => [slip, meal])),
  ),
);
// These are words of their own.
for (const word of ["inner", "diner", "bunch"]) SLIPS.delete(word);
/** A text with its short forms and slips written out: "luch w omar" is "lunch with omar". */
const writtenOut = (text: string) =>
  text
    .replace(/(?<![\p{L}\p{N}])w(?:\/\s*|\s+)(?=\p{L})/giu, "with ")
    .replace(/\p{L}+/gu, (word) => SLIPS.get(word.toLowerCase()) ?? word);

/** Between which hours something is, and between which it mostly is: a lunch may be at three, and rarely is. */
type Hours = [from: number, to: number, mostlyFrom: number, mostlyTo: number];

/** Each meal, by what it is called, with the hours it is eaten in. */
const MEALS: [name: RegExp, ...Hours][] = [
  [/\bbreakfast\b/i, 5, 11, 5, 10],
  [/\bbrunch\b/i, 9, 15, 9, 15],
  [/\blunch\b/i, 11, 15.5, 11.5, 14.5],
  [/\b(?:dinner|supper)\b/i, 17, 23.5, 17.75, 23.5],
  // "One drink turned into four", but not the beer you needed.
  [/\b(?:drinks|beers|cocktails|happy hour|(?:one|a) (?:quick )?(?:drink|beer|pint|cocktail)\b[^\n]{0,40}\b(?:two|three|four|five|six|seven|several|many))\b/i, 15, 28, 15, 28],
];
/** A part of the day. A holiday is all of it. */
const PARTS: [name: RegExp, from: number, to: number][] = [
  [/\bmorning\b/i, 5, 12],
  [/\b(?:noon|midday)\b/i, 11, 14],
  [/\bafternoon\b/i, 12, 18.5],
  [/\b(?:evening|toni(?:ght|te)|night out|(?:at|date|game|movie|pizza|taco|poker|trivia|quiz|karaoke|family|friday|saturday|sunday) night)\b/i, 16.5, 28],
  [/\b(?:thanksgiving|friendsgiving|christmas|xmas|easter|halloween|hanukkah|passover|new year['’]?s(?: eve| day)?|(?:4th|fourth) of july|(?:mother|father)['’]?s['’]? day|valentine['’]?s(?: day)?|trick[- ]or[- ]treat\w*)\b(?! (?:shopping|cards?|movies?|gifts?|presents?|list|music|songs?|cookies|sweater|vacation|break|is coming))/i, 5, 28],
];

const SPORTS = "tennis|pickleball|squash|badminton|ping[- ]pong|golf(?:ed|ing)?|basketball|soccer|volleyball|softball|baseball|frisbee|climb(?:ed|ing)|bouldering|yoga|surf(?:ed|ing)";
/** Something you go out for or do with others, so that photos of that time are likely photos of it. */
const OUTING = new RegExp(
  `\\b(?:${[
    "zoo|aquarium|library|park|playground|beach|pool|museum|gallery|exhibit(?:ion)?|garden|farm|pumpkin patch|festival|carnival|parade|fireworks|(?:the|state|county|street|book|art|craft) fair|(?:the|farmers['’]?|flea|street|night) market",
    "tour|sightseeing|picnic|potluck|barbecue|bbq|cookout|part(?:y|ies)|birthday|anniversary|housewarming|wedding|(?:baby|bridal) shower|reunion|graduation|recital|ceremony|baptism|funeral|thanksgiving|friendsgiving|halloween|trick[- ]or[- ]treat\\w*",
    "lake|river|pier|harbou?r|waterfalls?|trails?|woods|forest|mountains?|canyon|cabin|orchard|vineyard|winery|brewery|arcade|escape room|casino|ballpark|stadium|hot springs",
    "trivia|bingo|poker|(?:pub|bar) quiz|quiz night|open mic|improv|comedy (?:night|show|club|thing)|get-?togethers?|catch(?:ing)? up|caught up|\\d+(?:\\.\\d+)? ?(?:miles|mi|km)|(?:fresh|some) air|out of the house",
    "concert|gig|show|(?:a|the|school|['’]s) play|musical|opera|games?|(?:wine|beer|cheese|whiske?y|chocolate) tasting|match|tournament|practice|rehearsal|lessons?|hik(?:es?|ed|ing)|walk(?:ed|s|ing)?|stroll(?:ed)?|runs?|ran|\\d+ ?k|ride|rode|bik(?:ed|ing)|swim|swam|swimming|snowman|snowball|sled(?:ding)?|ski(?:ing|ed)?|skating|bowling|karaoke|dancing|kayak(?:ing)?|fishing|sailing|boat|camp(?:ing|ed)",
    SPORTS,
    "(?:date|movie|film|game|pizza|taco|family|craft) night|playdate|sleepover|visit(?:ed)?|visitors|explor(?:ed|ing)|road trip|day trip|spent the (?:day|morning|afternoon|evening|weekend)|(?:came|stopped|dropped) (?:over|by)|hung out|hanging out|celebrat(?:ed|ing|ion)|opened presents|decorat(?:ed|ing)|pick(?:ed|ing) (?:apples|pumpkins|berries|strawberries|blueberries)",
  ].join("|")})\\b`,
  "i",
);
/** It was good, whatever it was: photos of that time are likely of it. */
const GOOD_TIME =
  /\b(?:(?:tonight|tonite|this evening) was (?:\S+ ){0,2}(?:nice|fun|great|good|lovely|perfect|special|wonderful|amazing|magical)|(?:so much|such|a lot of|tons of|had|was|were) fun|fun (?:night|evening|day|time)|a blast|(?:haven['’]?t |never |we )?laugh(?:ed|ing) (?:so|like|until|till|a lot|all)|(?:what|such) an? (?:\S+ )?(?:night|evening)|(?:a|the) (?:\S+ )?(?:good|great|best|fun|lovely|nice|perfect|amazing|wonderful|beautiful|magical) (?:night|evening|time)|closed the place|stayed (?:way |far |much )?(?:too (?:late|long)|until|till))\b/i;
/** It speaks of where you are. */
const HERE = /\b(?:here|this (?:place|spot|view|beach|park|museum|restaurant|bar|caf[eé])|look at (?:this|that)|what an? (?:view|place|spot|sky|sunset))\b/i;
/** Things people say that only sound like an outing: "ran into Omar", "a grocery run". */
const FIGURE_OF_SPEECH =
  /\b(?:(?:grocery|coffee|food|school|store|beer|milk|dry|test) runs?|(?:run|runs|ran|running) (?:into|out|late|over|errands?|behind|low|down|through|away|up|off|a (?:bath|fever|temperature|report))|show(?:ed|s|ing)? (?:up|off|me|him|her|us|them)|no[- ]shows?|walk(?:ed|ing)? (?:out|in|away|(?:me|him|her|us|them) through)|(?:car|bus|train|uber|taxi|cab) ride|(?:doctor|vet|dentist|hospital)\S* visit|lake (?:shore|street|st|view|county|effect)|river (?:north|west|road)|out of the woods|cabin fever|trail mix|poker face|mountains? of|(?:caught|catch|catching) up (?:on|with (?:work|e-?mails?|laundry|sleep|chores))|(?:drove|drive|driving) (?:\S+ ){0,3}(?:miles|mi|km)|\d+(?:\.\d+)? ?(?:miles|mi|km) (?:away|from|per|to go|left)|(?:tennis|golf|yoga|soccer|basketball|baseball|climbing|running|hiking|walking|ski|swim|bowling) (?:rackets?|clubs|elbow|shoes|boots|balls?|mats?|pants|gloves?|gear|bag|helmet|goggles|suit|tickets?|season))\b/giu;
/** Seen on television, unless it says where: "watched golf". */
const ON_TV = new RegExp(`\\bwatch(?:ed|ing) (?:\\S+ )?(?:${SPORTS})\\b`, "giu");
/** Not yet: "booked tickets for the concert", "dinner with Omar tomorrow". */
const AHEAD =
  /\b(?:(?<!as )plan(?:ned|ning)|book(?:ed|ing)|(?:bought|got|scored) tickets|tickets (?:for|to)|reservations?|invited|invitation|rsvp|looking forward|excited (?:for|about)|can['’]?t wait|tomorrow|tmrw|next (?:week|weekend|month|year|summer|time|mon|tues|wednes|thurs|fri|satur|sun)\w*|need to|(?<!\b(?:was|were) )(?:going to|gonna)|remind(?:er)?|note to self|don['’]?t forget|remember to|(?:is|are) (?:(?:back|still) )?(?:on|off|happening|confirmed|booked|coming up)(?=[.!?,;]|$))\b/i;
/** Not at all: "didn't go to the party", "wanted to see the lions". */
const UNDONE = /(?:^|\b(?:i|we|and|but) )(?:did not|didn['’]?t|could not|couldn['’]?t) (?:go|come|make it|get to)\b|\b(?:skipped|bailed|should|want(?:s|ed)? to|wanna|cancel(?:l?ed)?|called off|fell through|(?:was|were) (?:going to|gonna|supposed to|meant to|planning (?:to|on)))\b/i;
const isElsewhen = (text: string) => AHEAD.test(text) || UNDONE.test(text);
const ELSEWHEN = new RegExp(`${AHEAD.source}|${UNDONE.source}`, "gi");
const CLAUSES = /(?<=[,;:])\s+|\s+[-–—]+\s+|\s+(?=(?:but|and|so) (?:(?:i|we|he|she|they|it|you)\b|(?:(?:the|my|our|his|her) )?[\p{L}'’]+ (?:wants?|wanted|got|is|was|has|had|will|needs?|should|said|says)\b))/iu;
/** Words that say nothing by themselves about what is meant. */
const LITTLE = new Set([...SMALL, ..."am are be been come coming did do for go going gone if im is it just m now re really s soon still super sadly finally unfortunately too unable very ve will would".split(" ")]);
/** Whether all there is in it is that something is still ahead, or was not to be: "can't wait", "skipped it". That is said of what stands before it. */
const isOnlyThat = (clause: string) => isElsewhen(clause) && words(clause.replace(ELSEWHEN, " ")).every((word) => LITTLE.has(word) || /^\d+(?:am|pm)?$/.test(word));
/** What a sentence says of that day: "Great dinner, we should go again" all but the end, and "Zoo with the kids, can't wait" nothing. */
function saidOfThen(sentence: string): string {
  const [first = "", ...more] = sentence.split(CLAUSES);
  if (AHEAD.test(first) || more.some(isOnlyThat)) return "";
  return [first, ...more].filter((clause) => !isElsewhen(clause)).join(" ");
}
/** Bringing somebody somewhere. What they are in photos for is something else, unless it was right then. */
const ERRAND = /\b(?:took (?:\S+ ){1,3}to (?:school|daycare|ballet|practice|the (?:airport|station|doctor|dentist|vet))|dropp(?:ed|ing)(?! by)|pick(?:ed|ing) (?:\S+ ){0,3}up|drop-?off|pick-?up)\b/i;
/** Done at home or at a desk, where nobody takes photos of it. */
const ODD_JOB = /\b(?:fix(?:ed|ing)|repair(?:ed|ing)|paint(?:ed|ing)|clean(?:ed|ing)|(?:un)?pack(?:ed|ing)|assembl(?:ed|ing)|install(?:ed|ing)|mow(?:ed|ing)|rak(?:ed|ing)|organiz(?:ed|ing)|laundry|chores|taxes|budget|homework|stud(?:ied|ying))\b/i;
const SHOPPING = /\b(?:shopp(?:ed|ing)|bought|browsed)\b/i;

const FAMILY = "kids?|children|family|boys|girls|husband|wife|baby";
/** These say who it was, by what they are to you. */
const OTHERS = "neighbou?rs?|team|cousins?|in-?laws|parents|class|brothers?|sisters?|son|daughter|nephews?|nieces?|aunt|uncle|girlfriend|boyfriend|partner|fianc[eé]e?|roommates?";
/** And these may be anyone. */
const ANYONE = "friends?|colleagues?|co-?workers?|folks|gang|crew|guys|ladies|group|everyone|everybody|people";
const withSome = (who: string) => new RegExp(`\\b(?:with|and|met|hosted) (?:(?:the|my|our|some|a|an|all|old|new|few|couple|of|two|three|four|whole)\\s+)*(?:${who})\\b`, "i");
/** Company without a name: "with friends". Whoever was planned was not there when it was "with the neighbors" instead. */
const [WITH_FAMILY, WITH_OTHERS, WITH_THESE] = [withSome(FAMILY), withSome(`${OTHERS}|${ANYONE}`), withSome(OTHERS)];
/** You met one person, and do not say who. */
const MET_SOMEBODY =
  /\b(?:met|ran into|bumped into|caught up with|(?:talked|chatted|spoke) (?:to|with))\s+(?:some(?:body|one)\b|(?:an?|my|the|this|another)\s+(?:\S+\s+){0,2}(?:friend|guy|man|woman|lady|girl|boy|couple|stranger|neighbou?r|classmate|roommate|teacher|boss|colleague|co-?worker|cousin)\b)/i;
/** "The kids were wild today": somewhere, with whoever is in the photos. */
const KIDS_DID = /\b(?:kids|children|boys|girls) (?:were|had|got|did|went|loved|hated|played|ran|fought|behaved)\b/i;
const EVERYONE = /\b(?:everyone|everybody|all of us|the whole (?:team|office|family|crew|class|gang))\b/i;
/** Something that goes on from the church to the dance floor. */
const ALL_DAY_LONG = /\b(?:wedding|festival|thanksgiving|christmas|reunion)\b/i;

/** Words of being at home, where the photos of a meal may well be of something else. */
const AT_HOME = /\b(?:at home|(?:in|out of) bed|sick all day|stay(?:ed|ing) (?:in|home)|came (?:over|by)|stopped by|had (?:\S+ ){1,4}over|made|cooked|baked|grilled|leftovers?|take-?out|delivery|ordered in|couch|backyard|patio|porch|living room|kitchen|our place|my place)\b/i;
const MADE = /\b(?:made|cooked|baked|grilled|ordered)\b/i;
const STAYED_IN = /\b(?:at home|stay(?:ed|ing) (?:in|home)|couch|backyard|patio|porch|living room|kitchen|our place|my place)\b/i;
/** Nowhere else than at your own home. A patio may be that of a restaurant. */
const OWN_HOME = /\b(?:at home|stay(?:ed|ing) (?:in|home)|couch|our place|my place)\b/i;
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
  const meals = MEALS.flatMap(([name, from, to, mostlyFrom, mostlyTo]): Hours[] => (name.test(said) ? [[from, to, /\bearly\b/i.test(said) ? from : mostlyFrom, /\blate\b/i.test(said) ? to : mostlyTo]] : []));
  return meals.length > 0 ? meals : PARTS.flatMap(([name, from, to]): Hours[] => (name.test(said) ? [[from, to, from, to]] : []));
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
const BETWEEN =
  /(?<=[,;:])\s+|\s+(?=(?:and |but |so )?(?:then|afterwards?|after that|later)\b)|\s+(?=and (?:i|we|he|she|they|had|went|took|got|met|picked|made|watched|played|saw|drove|walked|grabbed|did|came|finally)\b)/i;
const ONWARDS = /^(?:and |but |so )?(?:then|afterwards?|after that|later)\b/i;
const ON_THE_PHONE = /\b(?:called|phoned|facetimed|skyped|zoomed|texted|messaged|call with|on the phone)(?!\p{L})/iu;
/** Neither a meal nor an outing, and yet a thing of its own. */
const OF_ITS_OWN = new RegExp(`\\b(?:coffee (?:with|w/|at)|errands|worked)(?!\\p{L})|${ON_THE_PHONE.source}`, "iu");
/** What somebody else did: "his party was a disaster". */
const THEIRS = /^(?:(?:and|but|so|that) )?(?:he|she|they|his|her|their)\b/i;

/** What a note says, one thing after the other. What says no time and is no outing goes with what was said before it. */
function thingsIn(note: string, isNamed: (text: string) => boolean, hasMore: (text: string) => boolean): string[] {
  const isOccasion = (text: string) => {
    const said = saidOfThen(text);
    return said !== "" && !/\bthere\b(?! (?:was|were|is|are|had|has)\b)/i.test(said) && (OUTING.test(itself(said)) || hoursIn(said).length > 0 || OF_ITS_OWN.test(said) || isNamed(said));
  };
  const parts: string[] = [];
  for (const piece of sentencesOf(note).flatMap((sentence) => sentence.split(BETWEEN))) {
    const last = parts.at(-1);
    // What is said on the phone about somebody's day is not of yours.
    const isHearsay = last !== undefined && ON_THE_PHONE.test(last) && THEIRS.test(piece);
    if (last === undefined || (!isHearsay && isOccasion(piece) && (isOccasion(last) || (ONWARDS.test(piece) && (AHEAD.test(last) || hasMore(last)))))) parts.push(piece);
    else parts[parts.length - 1] = `${last} ${piece}`;
  }
  return parts;
}

/** How many words of a name a text has: "at Joe's" has one of "Joe's Diner". */
const sharedWith = (text: string, name: string) => words(name).filter((word) => !SMALL.has(word) && words(text).includes(word)).length;

/** The things each entry tells of. `planned` is what is in the calendar that day, in the words of each plan that say something. */
function partsOf({ notes, links, open }: Told, entry: number, planned: readonly string[][]): Part[] {
  const dishes = links.filter(({ role }) => role === "ate").map(({ name }) => words(name));
  const sites = links.filter(({ role, isTown }) => role === "at" && !isTown);
  const isSite = (text: string) => sites.some(({ name }) => sharedWith(text, name) > 0);
  const isDish = (text: string) => dishes.some((dish) => holds(words(itself(text)), dish));
  /** Something that was cooked, or that is in the calendar, is a thing of its own too, and so is "afterwards at Joe's". */
  const isNamed = (text: string) => (MADE.test(text) && isDish(text)) || planned.some((plan) => holds(words(itself(text)).map(stem), plan)) || (ONWARDS.test(text) && isSite(text));
  const all = notes.flatMap((note) => {
    const its = note.words.trim() === "" ? [""] : thingsIn(note.words, isNamed, (text) => isDish(text) || isSite(text));
    const tells = its.map((one) => sentencesOf(one).map(saidOfThen).join(" ").trim());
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
const isOuting = (part: Part) => part.isBare || OUTING.test(itself(part.tells)) || GOOD_TIME.test(part.tells);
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

/** How well photos fit a part. `isMeanwhile` says that they were taken while a plan was on that it is surely about. */
function fitOf(part: Part, moment: Moment, homes: readonly Point[], isMeanwhile: boolean): Fit {
  const { tells, hours, between, next, written, isBare } = part;
  const { spot, isRoutine, isHome, people } = moment;
  if (!isBare && tells === "") return NO;
  const isIn = ([from, to]: Hours) => moment.to >= from && moment.from <= to;
  const isThen = hours.some(isIn);
  const isMostlyThen = hours.some(([, , from, to]) => moment.to >= from && moment.from <= to);
  if (isFromAfar(part) || (people.length > 0 && ALONE.test(tells)) || (hours.length > 0 && !isThen)) return NO;
  // You cannot have been in two places at once.
  if (written.some((note) => spot && note.spot && note.hour >= moment.from && note.hour <= moment.to && distance(note.spot, spot) > 2 * SAME_SPOT_M)) return NO;

  if (isAt(part, moment)) return SURE;
  // What was watched on the couch was not where these were taken. "Now on the couch" says nothing about the dinner before.
  if (moment.places.length > 0 && OWN_HOME.test(sentencesOf(tells)[0] ?? "")) return NO;
  const places = placesOf(part);
  const away = spot && places.length > 0 && places.every((place) => place.spot) ? Math.min(...places.map((place) => distance(spot, place.spot as Point))) : null;
  if (away !== null && away > ELSEWHERE_M) return NO;
  const towns = part.links.filter(({ role, isTown }) => role === "at" && isTown).map((town) => isInTown(moment, town));
  if (towns.length > 0 && towns.every((isIn) => isIn === false)) return NO;

  const after = since(part, moment);
  const isJustNow = after !== null && after >= -JUST_BEFORE && after <= JUST_AFTER;
  const isRightThen = after !== null && Math.abs(after) <= JUST_BEFORE;
  const shown = isShown(part, moment);
  const wasWrittenThere = written.some((note) => spot && note.spot && note.hour >= moment.from - 2 * JUST_BEFORE && note.hour <= moment.to + SOON_AFTER && distance(note.spot, spot) <= SAME_SPOT_M);
  // Written before the photos, it is about something earlier, unless they show the one it names, there and then.
  if (after !== null && after < -JUST_BEFORE && !((shown || wasWrittenThere) && after >= -SOON_AFTER)) return NO;
  if (away !== null) return isJustNow || isThen ? MAYBE : NO;
  if (isMeanwhile) return SURE;

  const atHome = AT_HOME.test(tells) || WITH_FAMILY.test(tells);
  const [outing, isOfPhotos] = [isOuting(part), mayHavePhotos(part)];
  const isTalk = TALK.test(tells) && !isOfPhotos;
  if (shown) {
    // Something they said may be of the evening there are photos of. With nobody else in them, it is.
    if (isTalk) return !isJustNow && !isThen ? NO : showsAnother(part, moment) ? MAYBE : SURE;
    if (!isOfPhotos && !isJustNow && !isThen) {
      // The dinner before a film is not the film, and the lake is not where the sink was fixed.
      if (!isRoutine && has(part, "read", "watched", "listened")) return after !== null && after <= SOON_AFTER ? MAYBE : NO;
      if (ODD_JOB.test(tells)) return NO;
      if (!isRoutine && (SHOPPING.test(tells) || (ERRAND.test(tells) && after !== null && after <= SOON_AFTER))) return MAYBE;
    }
    // Only about them, and not about something you did.
    if (!isOfPhotos && !isThen && !TOGETHER_WITH.test(tells) && inPerson(part).length > 0 && inPerson(part).every(({ medium }) => medium === "unknown")) return isRoutine ? NO : MAYBE;
    // Somebody it names, at some other time of the day, is no more than that.
    return isJustNow || isThen || (!ERRAND.test(tells) && (atHome || !isRoutine) && (isOfPhotos || TOGETHER_WITH.test(tells))) ? SURE : NO;
  }

  if (!isRoutine && HERE.test(tells) && (wasWrittenThere || isRightThen)) return SURE;
  const isWithSome = WITH_FAMILY.test(tells) || (WITH_OTHERS.test(tells) && !TALK.test(tells));
  const isKnown = people.some(({ id }) => id !== null);
  const isNewFace = people.some(({ id, could }) => id === null && could.length === 0);
  if (!isOfPhotos && !(isJustNow && (isWithSome || (isRoutine && STAYED_IN.test(tells)))) && !(isThen && WITH_FAMILY.test(tells))) {
    // Somebody without a name in the words, and somebody the log does not know in the photos.
    if (!isRoutine && company(part).length === 0 && ((isNewFace && MET_SOMEBODY.test(tells)) || (isKnown && KIDS_DID.test(tells)))) return MAYBE;
    if (isRoutine || isTalk || has(part, "read", "watched", "listened") || ERRAND.test(tells)) return NO;
    // Written right there, between one photo and the next. A little later they are of what you saw, unless there is somebody in them.
    if (wasWrittenThere && (after === 0 || (isJustNow && people.length === 0))) return SURE;
    return isKnown && isRightThen ? MAYBE : NO;
  }
  if (wasWrittenThere) return SURE;
  if (isRoutine && !atHome && !outing) {
    if (people.length === 0) return NO;
    // Cake for everyone, or pancakes a moment ago: these are the ones who had some.
    if (isJustNow && (EVERYONE.test(tells) || (isHome && has(part, "ate")))) return SURE;
    if (isJustNow && isWithSome && isNewFace) return MAYBE;
    if (!isThen || WITH_OTHERS.test(tells)) return NO;
    return people.some(({ id }) => id !== null && part.everyone.includes(id)) ? BY_TIME : MAYBE;
  }
  // With somebody else than whoever is named. They were all there when it was written meanwhile, or straight after an outing.
  if (inPerson(part).length > 0 && showsAnother(part, moment) && !(isJustNow && (outing || (after ?? 0) <= 0))) return isJustNow || isThen ? MAYBE : NO;
  // The whole day was spent there, and that is not where you live.
  if (towns.some(Boolean) && hours.length === 0 && outing && !homes.some((home) => spot && distance(home, spot) <= TOWN_M)) return SURE;
  if (isJustNow || isThatSort(part, moment)) return SURE;
  if (places.length > 0) return isThen || outing ? MAYBE : NO;
  if (isThen) return isMostlyThen ? BY_TIME : MAYBE;
  // What was cooked at home is told of like an outing.
  if (!outing && !(isHome && MADE.test(tells) && has(part, "ate"))) return !isRoutine && isKnown && has(part, "ate", "drank") && after !== null && after <= SOON_AFTER ? MAYBE : NO;
  // Of "a tasting, then dinner" photos from the evening are of the dinner.
  if (after !== null && after <= SOON_AFTER && !next.some(isIn)) return BY_TIME;
  // Told in a row, it was after the brunch and before the dinner.
  const isBetween = moment.from >= (between.from ?? 0) && moment.to <= (between.to ?? 48);
  const isBound = (between.from !== null && between.to !== null) || ((between.from !== null || between.to !== null) && isWithSome && people.length > 0);
  return isBetween && isBound ? BY_TIME : MAYBE;
}

const isSameSpot = (a: Moment, b: Moment) => (a.spot && b.spot ? distance(a.spot, b.spot) <= SAME_SPOT_M : a.spot === b.spot);
const isWithSameOne = (a: Moment, b: Moment) => !a.isRoutine && !b.isRoutine && a.people.some(({ key }) => b.people.some((other) => other.key === key));
/** On the way home from it, or for dessert around the corner: the same people, close by and right after or before. */
const goesOn = (a: Moment, b: Moment) => isWithSameOne(a, b) && a.spot !== null && b.spot !== null && distance(a.spot, b.spot) <= ELSEWHERE_M && Math.max(a.from - b.to, b.from - a.to) <= JUST_AFTER;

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

/** How well all photos fit all parts, with what you said about them. `sure` is the plans each part is surely about. */
function fitsOf(told: readonly Told[], parts: readonly Part[], moments: readonly Moment[], homes: readonly Point[], sure: readonly (readonly Plan[])[]): Fit[][] {
  const fits = parts.map((part, index) =>
    moments.map((moment, at): Fit => (told[part.entry]?.notIts?.includes(at) ? NO : fitOf(part, moment, homes, !moment.isRoutine && (sure[index] ?? []).some((plan) => isSight(part, plan) && isMeanwhile(moment, plan))))),
  );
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
function shareOut(told: readonly Told[], parts: readonly Part[], moments: readonly Moment[], homes: readonly Point[], plans: readonly (readonly Plan[])[]): Share[] {
  const fits = fitsOf(told, parts, moments, homes, plans);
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
    if (best !== undefined) {
      const its = [...said, ...(placesOf(part).length === 1 || mealsIn(part.tells).length === 1 ? alike(best, sure) : sure), ...alike(best, byTime)];
      const allDay = ALL_DAY_LONG.test(part.tells) ? [...byTime, ...maybe].filter((at) => !its.includes(at) && its.some((other) => isWithSameOne(moments[at] as Moment, moments[other] as Moment))) : [];
      return { its: [...its, ...allDay], after: [], maybe: [] };
    }
    const [first] = byTime;
    if (first === undefined) return { its: [], after: [], maybe: maybe.slice(0, 1).flatMap((at) => alike(at, maybe)) };
    const there = alike(first, byTime);
    // Taken in two places at a time that both fit, there is no telling which.
    return there.length === byTime.length ? { its: there, after: [], maybe: [] } : { its: [], after: [], maybe: there };
  });
  // A wedding goes on from the church to the dance floor, also when one is told of after the other.
  for (const [index, share] of shares.entries()) {
    if (!ALL_DAY_LONG.test(parts[index]?.tells ?? "")) continue;
    const others = shares.flatMap(({ its }, other) => (other !== index && parts[other]?.entry === parts[index]?.entry ? its : []));
    const same = share.maybe.filter((at) => others.some((other) => isWithSameOne(moments[at] as Moment, moments[other] as Moment)));
    if (same.length > 0) [share.its, share.maybe] = [[...share.its, ...same], []];
  }
  // What was not of the lunch after all may be of the museum before it.
  for (const at of moments.keys()) {
    if (shares.some(({ its, maybe }) => its.includes(at) || maybe.includes(at))) continue;
    const other = shares.find((_, index) => index !== owner[at] && (fits[index]?.[at] ?? NO) >= SURE);
    if (other) [other.its, other.maybe] = [[...other.its, at], []];
  }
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
/** Said of something planned, it did not happen that way. The start of it can be missed, though. */
const NOT_AS_PLANNED =
  /\b(?:instead|cancel\w*|called off|bailed|backed out|too (?:tired|sick) (?:to|for)|fell through|no[- ]shows?|postpone\w*|reschedule\w*|skipped|(?:missed|missing)(?! (?:the |my |our )?(?:start|beginning|opener|opening|first|end|ending|last|bus|train|turn|exit))|(?:did not|didn['’]?t|could not|couldn['’]?t) (?:go|come|make it|show|happen)|(?:moved|pushed|bumped)\b[^.!?]*\b(?:next|tomorrow|later|another|(?:mon|tues|wednes|thurs|fri|satur|sun)day)|(?:i|we) (?:was|were) (?:going|supposed|meant|planning) to)\b/i;
/** In the end it did. */
const AFTER_ALL = /\b(?:almost|nearly|after all|went anyway|(?:glad|happy) (?:that )?(?:i|we) (?:went|came|made it))\b/i;
/** Said of somebody, that one did not come, and it may have taken place all the same. */
const STAYED_AWAY = /\b(?:bailed|backed out|no[- ]shows?|missed|missing|(?:did not|didn['’]?t|could not|couldn['’]?t) (?:come|make it|show))\b/i;
/** "What a show" is about whatever was on. */
const WHATEVER = /\b(?:show|concert|gig|play|musical|opera|movie|film|game|match|party|class|lesson|appointment|meeting|event|performance)\b/i;
/** "No cavities" is about the dentist: what people say of an appointment without calling it one. */
const KINDRED: [plan: RegExp, said: RegExp][] = [
  [/\b(?:dentist|dental|orthodontist|hygienist|teeth)\b/i, /\b(?:cavit(?:y|ies)|teeth|tooth|gums|floss\w*|fillings?|crowns?|root canal|numb|braces|retainer)\b/i],
  [/\b(?:eye|optometrist|optician|ophthalmologist|vision)\b/i, /\b(?:pupils?|dilat\w*|new (?:glasses|prescription|contacts|lenses))\b/i],
  [/\b(?:hair|haircut|barber|salon|stylist)\b/i, /\b(?:cut (?:it|off|my hair)|bangs|trim(?:med)?|highlights|new hair\w*)\b/i],
  [/\b(?:doctor|dr|physical|check-?up|clinic|dermatologist|x-?ray)\b/i, /\b(?:doctor|blood (?:pressure|work|test)|cholesterol|prescri\w+|vaccin\w*|flu shot|x-?ray)\b/i],
  [/\b(?:vet|veterinar\w*)\b/i, /\b(?:shots|vaccin\w*|x-?ray|stitches|fleas)\b/i],
  [/\b(?:mechanic|garage|tires?|oil change|(?:car|auto) (?:service|repair|inspection))\b/i, /\b(?:brakes?|tires?|oil|engine|transmission|mechanic|inspection|(?:took|brought) the car in|picked up the car)\b/i],
  [/\b(?:gym|workout|trainer|crossfit|pilates|spin)\b/i, /\b(?:work(?:ed)? ?out|lifted|leg day|squats?|deadlifts?|bench(?:ed)?|sore)\b/i],
];
/** So long after an appointment it is still told of like that, in hours. */
const STILL_SAID = 4;
/** What a plan says about a game that has a name, or a film. */
const [GAMES, FILMS] = [new Set(["gam", "board", "card", "video"]), new Set(["movy", "movi", "film", "cinema", "screen"])];
/** Where there is something to see. */
const VENUE = /\b(?:theat(?:er|re)|cinema|arena|stadium|ballpark|field|hall|palace|auditorium|club|cellar|lounge|bar|park|gardens?|museum|church|school)\b/i;

/** "swimming", "swims" and "swim" count as one word, and so do "hiking" and "hike". */
function stem(word: string): string {
  const cut = word.replace(/(ing|ed|es|s|e)$/, "");
  return (cut.length >= 3 ? cut : word).replace(/([^aeiou])\1$/, "$1").replace(/i$/, "y");
}
/** What everybody does on any day. That there was a dinner does not say that it was the one with Grandma. */
const EVERYDAY = new Set("breakfast brunch lunch dinner supper coffee drink tea food call phone walk run work workout gym kid children family home school".split(" ").map(stem));
/** Who it is with, and not what it is. */
const WHOSE = new Set("kid kids children family boys girls".split(" "));
const holds = (outer: readonly string[], inner: readonly string[]) => inner.length > 0 && inner.every((word) => outer.includes(word));

/** What a plan is, apart from who and where: "lunch" for "Lunch with Sam at Joe's". Nothing for "Sam". */
function whatOf({ title, people, places, newPlace }: Plan): string[] {
  const names = new Set([...people.map(({ name }) => name), ...places.map(({ name }) => name), WITH.exec(title)?.[1] ?? ""].flatMap(words).filter((word) => !WHOSE.has(word)));
  // "DMV" at "DMV North" is what it is. "Drinks at The Office" names the place.
  const said = newPlace === null ? title : title.replace(/(?:\bat\b|@).*$/i, " ");
  return [...new Set(words(itself(said)).filter((word) => !SAYS_LITTLE.has(word) && !names.has(word) && !/^\d+$/.test(word)).map(stem))];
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
/** The same with some more time around it, for what has something else in common with the plan. */
const isAround = ({ from, to }: Plan, hour: number) => from !== null && to !== null && hour >= from - 2 * JUST_BEFORE && hour <= to + SOON_AFTER;
const isWrittenAt = ({ written }: Part, plan: Plan) => written.some(({ hour, spot }) => spot && wasOn(plan, hour) && plan.places.some((place) => place.spot && distance(place.spot, spot) <= SAME_SPOT_M));

/** Whether what you told rules a plan out: it was with someone else, somewhere else, another meal, or a call. */
function differs(part: Part, plan: Plan, isTheThing: boolean): boolean {
  const { words: said, written } = part;
  if (written.length > 0 && plan.from !== null && written.every(({ hour }) => hour < (plan.from ?? 0) - 2 * JUST_BEFORE)) return true;
  if (plan.people.length > 0 || WITH.test(plan.title)) {
    const names = inPerson(part).length + couldBe(part, "person").length;
    // A show you saw alone after all was still that show.
    if (names > 0 ? !samePeople(part, plan) : !isTheThing && isWithoutThem(part)) return true;
  }
  if (isSomewhere(plan) && (AT_HOME.test(said) || (placesOf(part).length > 0 && !samePlace(part, plan)))) return true;
  const [mine, planned] = [mealsIn(said), mealsIn(plan.title)];
  if (mine.length > 0 && planned.length > 0 && !mine.some((meal) => planned.includes(meal))) return true;
  return isFromAfar(part) && (isSomewhere(plan) || planned.length > 0);
}
/** Alone, or with people who are somebody else. */
const isWithoutThem = ({ words: said }: Part) => ALONE.test(said) || WITH_THESE.test(said);

/** Who of a plan stayed away, going by what you said that day. Null when nothing came of it at all: "Grandma cancelled tonight". */
function missingFrom(plan: Plan, told: readonly Told[]): Set<string> | null {
  const missing = new Set<string>();
  const what = whatOf(plan);
  const saysIt = (text: string) => words(text).some((word) => what.includes(stem(word)));
  const all = told.flatMap(({ notes }) => notes.flatMap((note) => sentencesOf(note.words)));
  for (const sentence of all) {
    if (!NOT_AS_PLANNED.test(sentence) || AFTER_ALL.test(sentence)) continue;
    // "Instead of cleaning" says that nothing came of the cleaning.
    const said = /\binstead of (.*)/i.exec(sentence)?.[1] ?? sentence;
    const named = plan.people.filter(({ name }) => words(name).some((word) => words(said).includes(word)));
    if (named.length === 0 && !saysIt(said)) continue;
    const isTold = all.some((other) => words(other === sentence ? other.replace(/[^,;]*$/, "") : other).some((word) => what.includes(stem(word)) && !EVERYDAY.has(stem(word))));
    if (!STAYED_AWAY.test(sentence)) return null;
    // Everyone else was there, or nobody and you went all the same.
    if (named.length > 0 && (named.length < plan.people.length || isTold)) for (const { id } of named) missing.add(id);
    else if (named.length === 0 && ALONE.test(sentence)) for (const { id } of plan.people) missing.add(id);
    else return null;
  }
  return missing;
}

/** What a part of an entry and a plan have in common. */
interface Common {
  score: number;
  /** What that is: words of both, or who, where and when. */
  by: string[];
  /** Something that does not happen every day. */
  isTheThing: boolean;
  /** Nothing but the time, and that it was good. */
  isOnlyThen: boolean;
}

/** Whether a plan is told of in other words: a game by its name, or "no cavities" for the dentist. */
function inOtherWords(part: Part, plan: Plan, what: readonly string[]): Pick<Common, "by" | "isTheThing"> | null {
  const isAll = (kind: ReadonlySet<string>) => what.length > 0 && what.every((word) => kind.has(word));
  if (has(part, "played") && isAll(GAMES)) return { by: ["a game"], isTheThing: true };
  // Films are mostly watched at home.
  if (has(part, "watched") && isAll(FILMS)) return { by: ["a film"], isTheThing: false };
  if ((company(part).length > 0 && !samePeople(part, plan)) || part.written.some(({ hour }) => hour > (plan.to ?? 48) + STILL_SAID)) return null;
  return KINDRED.some(([planned, said]) => planned.test(plan.title) && said.test(part.words)) ? { by: ["an appointment"], isTheThing: what.some((word) => !EVERYDAY.has(word)) } : null;
}

/** What a part and a plan have in common when that is no more than the time, and who or where. */
const THEN = "then";
/** You were with somebody, and nothing says what you did. */
const CAUGHT_UP = /\b(?:catch(?:ing)? up|caught up|get-?togethers?|hung out|hanging out|(?:good|great|nice|lovely) to see)\b/gi;

function inCommon(part: Part, plan: Plan): Common | null {
  if (plan.from === null || part.isBare !== (part.words === "")) return null;
  const said = new Set(words(itself([part.words, ...part.links.map(({ name }) => name)].join("\n"))).map(stem));
  const what = whatOf(plan);
  const isClose = part.written.some(({ hour }) => isAround(plan, hour));
  const inWords = what.filter((word) => said.has(word));
  const isOnlyWhose = inWords.every((word) => WHOSE.has(word));
  const same = inWords.length === 0 ? inOtherWords(part, plan, what) : { by: inWords, isTheThing: inWords.some((word) => !EVERYDAY.has(word)) };
  if (differs(part, plan, same?.isTheThing === true)) return null;
  const [who, where] = [samePeople(part, plan), samePlace(part, plan)];
  const score = (same?.by.length ?? 0) * 3 + (who ? 2 : 0) + (where ? 2 : 0);
  // "The kids" alone say nothing hours later.
  if (same && (inWords.length === 0 || !isOnlyWhose || isClose)) return { score, ...same, isOnlyThen: inWords.length > 0 && isOnlyWhose };
  const then = { by: [THEN], isTheThing: false, isOnlyThen: false };
  // Nothing in common but the time, and who or where.
  if (who || where || isWrittenAt(part, plan)) return isClose || part.written.length === 0 || what.length === 0 ? { ...then, score: Math.max(score, 2) } : null;
  const isThen = part.written.some(({ hour }) => wasOn(plan, hour)) || part.hours.some(([from, to]) => (plan.to ?? 0) >= from && (plan.from ?? 48) <= to);
  if (what.length === 0) return isThen && mealsIn(part.words).length > 0 ? { ...then, score: 1 } : null;
  if (!isClose) return null;
  if (WHATEVER.test(part.words) && mealsIn(plan.title).length === 0) return { ...then, score: 1 };
  const isMeal = mealsIn(part.words).length > 0;
  // "Best ramen in months", with a lunch in the calendar.
  if (has(part, "ate") && !isMeal && mealsIn(plan.title).length > 0 && !/\bdesk\b/i.test(part.words)) return { ...then, score: 1, isOnlyThen: true };
  // "We closed the place down", and nothing about what it was.
  const rest = part.words.replace(CAUGHT_UP, " ");
  const isOther = OUTING.test(itself(rest)) || isMeal || has(part, "read", "watched", "listened", "played");
  return (GOOD_TIME.test(part.words) || (rest !== part.words && plan.people.length > 0)) && !isOther ? { ...then, score: 1, isOnlyThen: true } : null;
}

interface Kept {
  at: number;
  part: number;
  common: Common;
  /** Who was to be there and was not. */
  missing: ReadonlySet<string>;
}

/** Which part of which entry each plan is, by its place among the parts. Nothing where two would do: with two lunches in the calendar, "lunch" could be either. */
function kept(parts: readonly Part[], plans: readonly Plan[], told: readonly Told[]): Kept[] {
  const all = plans.flatMap((plan, at) => {
    const missing = missingFrom(plan, told);
    return missing === null ? [] : parts.flatMap((one, part) => {
      const common = told[one.entry]?.notPlans?.includes(at) ? null : inCommon(one, plan);
      return common ? [{ at, part, common, missing }] : [];
    });
  });
  /** Of two notes about a cake, the one written right after it was picked up is about that. */
  const weight = ({ at, part, common }: Kept) => common.score + (parts[part]?.written.some(({ hour }) => isAround(plans[at] as Plan, hour)) ? 0.5 : 0);
  const fitting = all.filter((one) => {
    const { at, part, common } = one;
    const isAsGood = all.filter((other) => other.at === at && other.part !== part && weight(other) >= weight(one));
    // Two things one entry tells of are no two answers. The first will do.
    if (isAsGood.some((other) => weight(other) > weight(one) || parts[other.part]?.entry !== parts[part]?.entry || other.part < part)) return false;
    return !all.some((other) => other.part === part && other.at !== at && other.common.score >= common.score && other.common.by.some((word) => common.by.includes(word)));
  });
  // One with nothing but the time in common gives way to one that is in the words.
  return fitting.filter(({ at, part, common }) => !common.by.includes(THEN) || !fitting.some((other) => other.part === part && other.at !== at && other.common.score > common.score));
}

/** Whether a plan was surely kept, going by the words alone: it is that very thing, with the same people, at that place, or "we" did it. */
const isSurely = (part: Part, plan: Plan, { isTheThing, isOnlyThen }: Common) =>
  isTheThing || samePeople(part, plan) || samePlace(part, plan) || isWrittenAt(part, plan) || (plan.people.length > 0 && WE.test(part.words) && !isOnlyThen);
/** Whether people take photos of it. */
const isSight = (part: Part, plan: Plan) =>
  has(part, "watched", "played", "ate", "drank", "at") || mealsIn(plan.title).length > 0 || OUTING.test(itself(plan.title)) || VENUE.test([...plan.places.map(({ name }) => name), plan.newPlace].join(" "));
/** Whether photos were taken while a plan was on, and not somewhere else. */
function isMeanwhile({ from, to, spot }: Moment, plan: Plan): boolean {
  if (plan.from === null || plan.to === null) return false;
  const both = Math.min(to, plan.to) - Math.max(from, plan.from);
  return both >= 0 && both >= (to - from) / 2 && plan.places.every((place) => !place.spot || !spot || distance(place.spot, spot) <= SAME_SPOT_M);
}

/** Whether somebody is only said to have done something, like "Omar had a spreadsheet". That does not say who else was there, and "Omar came" or "with Omar" does. */
const isOnlySaidOf = ({ words: said }: Part, name: string) =>
  words(name).some((word) => {
    const its = literally(word);
    const does = `(?:^|[.!?;,:]\\s+|\\b(?:and|but|so|because|when|then|until|that|where|while)\\s+)${its}\\s+(?!(?:and|or|at|in|on|for|came|joined|visited|stopped|dropped|showed|stayed)\\b|&|\\+)\\p{L}`;
    return new RegExp(does, "iu").test(said) && !new RegExp(`(?:\\b(?:with|met|saw|joined)|&|\\+)\\s+${its}(?!\\p{L})`, "iu").test(said);
  });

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
export function whatElse(asTold: readonly Told[], moments: readonly Moment[], plans: readonly Plan[], homes: readonly Point[] = []): Found[] {
  const told = asTold.map((entry) => ({ ...entry, notes: entry.notes.map((note) => ({ ...note, words: writtenOut(note.words) })) }));
  const inCalendar = plans.map((plan) => whatOf(plan).filter((word) => !EVERYDAY.has(word))).filter((what) => what.length > 0);
  const parts = told.flatMap((entry, at) => partsOf(entry, at, inCalendar));
  const planned = kept(parts, plans, told);
  const surely = parts.map((part, at) => planned.flatMap(({ at: which, part: its, common }) => (its === at && isSurely(part, plans[which] as Plan, common) ? [plans[which] as Plan] : [])));
  const shares = shareOut(told, parts, moments, homes, surely);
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

      for (const { at: which, common, missing } of planned.filter((one) => one.part === at)) {
        const plan = plans[which] as Plan;
        const isShown = known.some(({ id }) => plan.people.some((person) => person.id === id));
        const isElsewhere = mine.some(({ spot }) => spot && plan.places.length > 0 && plan.places.every((its) => its.spot && distance(its.spot, spot) > SAME_SPOT_M));
        const medium = mediumOf(part, plan);
        const adds: FoundLink[] = [];
        if (!saysWhere(part) && !isElsewhere && where.length !== 1) {
          const [its, other] = plan.places;
          // Home and work are too ordinary to be said.
          if (its && !other && !its.isRoutine) adds.push({ role: "at", id: its.id, name: its.name, from: "calendar" });
          else if (!its && plan.newPlace) adds.push({ role: "at", id: null, name: plan.newPlace, from: "calendar" });
        }
        // What a photo shows goes before what was planned, and so does everyone you name.
        if (company(part).every(({ name }) => isOnlySaidOf(part, name)) && couldBe(part, "person").length === 0 && known.length === 0 && medium && !isWithoutThem(part)) {
          for (const { id, name } of plan.people) if (!missing.has(id) && !comesUp(entry, name)) adds.push({ role: "with", id, name, medium, from: "calendar" });
        }
        const isSame = samePeople(part, plan) || samePlace(part, plan) || isShown || mine.some((moment) => moment.places.some(({ id }) => plan.places.some((its) => its.id === id)));
        if (isSame || isSurely(part, plan, common)) {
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
