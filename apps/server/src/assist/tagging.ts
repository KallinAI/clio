import { fittingTags, noteAbout, type NotedTag, notedTags, type SaidWhen, saidWhen, TAG_STARTERS } from "@forget-me-not/schema";
import type { StoredExchange } from "../db/schema.ts";
import { DISHES, EATEN, NO_PRESENT } from "./given.ts";
import type { TagWithDetails } from "./held.ts";
import { norm, SMALL, words } from "./match.ts";
import type { Assistant, AssistantProblem, AssistantRequest } from "./provider.ts";
import { asker } from "./read.ts";
import { LOOKING_BACK } from "./thatDay.ts";

/**
 * What a note is tagged with, from what it means and not from a word in it:
 * "Got Mom a blanket" is a gift, and "on my way to work" is not about work. The
 * model picks from the tags there are and copies the words it goes by. In a
 * long note it takes what somebody else did, or a memory, for what the day was
 * about, so there it is asked once more. Rules have the last word. What somebody
 * says one of their tags is for is all that counts for it, and is asked by itself.
 */

/** A tag of the log to pick from. */
export interface OwnTag {
  name: string;
  /** What it is for, in their own words, when they said so. */
  about?: string | null;
  /** Only they put it on. It is never given here. */
  byHand?: boolean;
  /** What was tagged with it before, in the words of an entry or two. */
  before: readonly string[];
  /** What it says more about. */
  details?: TagWithDetails["details"];
}

/** They said nothing of it, so there is only its name to go by, and what has it. */
const isOpen = ({ about, byHand }: OwnTag) => !about && !byHand;
const isMeant = ({ about, byHand }: OwnTag) => Boolean(about) && !byHand;
/** The ones every log begins with, spelled the way they are in this one. One that they use in a way of their own is not among them. */
const startersIn = (own: readonly OwnTag[]) =>
  TAG_STARTERS.flatMap(({ name, about }) => {
    const its = own.find((one) => norm(one.name) === norm(name));
    return !its || isOpen(its) ? [{ name: its?.name ?? name, about }] : [];
  });
const isStarter = ({ name }: OwnTag) => TAG_STARTERS.some((one) => norm(one.name) === norm(name));
/** "Japan 2018": what is over takes nothing new. */
export const isOver = ({ name }: Pick<OwnTag, "name">) => /\b(?:19|20)\d\d\b/.test(name);
/** The tags that nobody but them has, which are known by what they were used for. */
const byUse = (own: readonly OwnTag[]) => own.filter((tag) => isOpen(tag) && !isStarter(tag) && !isOver(tag));
/** Those, and every one that they said the purpose of. */
export const theirOwn = (own: readonly OwnTag[]) => [...byUse(own), ...own.filter(isMeant)].map(({ name }) => name);

const INSTRUCTIONS = `Someone writes short notes about their day. You tag a note, so that they can find all of one kind later.`;
const HOW = `Give a tag when what the note tells of is that very thing, also when the note does not use the word for it. A word that only comes up is not enough: "on my way to work" is not about work. Many notes get no tag at all: seeing friends, eating out, a film, a book, an ordinary evening. Few get more than one.

For each tag that fits, first copy the few words of the note that say so, as "words", then name the "tag". When none fits, the list is empty.

Example: "Got Tom a scarf for his birthday, he wore it all evening."
{"tags":[{"words":"Got Tom a scarf for his birthday","tag":"gift"}]}

Example: "Lunch with Tessa after work, the gnocchi was so good."
{"tags":[]}

Example: "Unpacked at last. The lake is right outside the window."
{"tags":[{"words":"Unpacked at last. The lake is right outside the window","tag":"travel"}]}`;

const lineOf = ({ name, before }: OwnTag) => `- ${name}${before.length > 0 ? `: used for ${before.map((words) => `"${words}"`).join(" and ")}` : ""}`;

export function tagRequest(text: string, tags: readonly OwnTag[]): AssistantRequest {
  const own = byUse(tags);
  return {
    shape: "tags",
    instructions: [
      INSTRUCTIONS,
      ...(own.length > 0 ? [`These are the tags they use. When one of them fits, take that one:\n\n${own.map(lineOf).join("\n")}`] : []),
      `${own.length > 0 ? "Other tags to pick from" : "The tags to pick from"}:\n\n${startersIn(tags).map(({ name, about }) => `- ${name}: ${about}`).join("\n")}`,
      HOW,
    ].join("\n\n"),
    text: `<note>\n${text}\n</note>`,
  };
}

// ---------------------------------------------------------------------------
// The second look, for tags of one's own
// ---------------------------------------------------------------------------

const FITS = `Someone writes short notes about their day and puts tags on them, words of their own, to find all of one kind later. After a note come some of their tags, numbered, each with a note that has it already. Say for each tag whether it belongs on the new note too.

It belongs when the note tells of the same kind of thing. The same person, place or book alone is no reason. First say in a few words what the tag is for, as "for", then what the new note tells of, as "tells", and then whether the tag "fits".`;

/** So many of the tags somebody uses most are asked about for every note. The first look seldom thinks of them. */
const OFTEN = 6;

/** "birthday" was on a dinner at Joe's, and the next lunch at Joe's is no birthday. */
export const fitRequest = (text: string, tags: readonly OwnTag[]): AssistantRequest => ({
  shape: "fits",
  instructions: FITS,
  text: `<note>\n${text}\n</note>\n<tags>\n${tags.map(({ name, before }, at) => `${at + 1}. ${name}${before[0] ? `, on the note "${before[0]}"` : ""}`).join("\n")}\n</tags>`,
});

// ---------------------------------------------------------------------------
// Tags that somebody says the purpose of
// ---------------------------------------------------------------------------

/**
 * Asked whether a tag fits, a small model likes to say yes, and goes by a word:
 * chicken wings are birds. Having it pick, with what most notes are about among
 * the things to pick from, takes that away.
 */
const EVERYDAY = ["a meal, or something to eat or drink", "seeing friends or family", "a film, a show, a book or music", "work", "getting somewhere", "chores and errands", "something else"];

const ABOUT = `Someone writes short notes about their day. After a note come things that a note can be about, numbered. First come tags of their own, each with what it is for, then everyday things. Say which of them the note is about.

First say what happened, in a few words of your own, as "happened". Then list the numbers of what the note is about, the best one first, as "about". Mostly that is one, seldom two or three. A word, a person or a place that has to do with a tag is not enough: then it is about one of the everyday things. What they say a tag is not for is never about that tag.

Example: the note "Tuna melt at the diner, extra pickles":
1. tank, for my fish and how they are doing
2. a meal, or something to eat or drink
3. seeing friends or family
{"happened":"they ate a sandwich","about":[2]}

Example: the note "Two of the small ones are hiding behind the filter again", with the same things:
{"happened":"their fish are hiding in the tank","about":[1]}`;

/** A film somebody watched is a film to the model, and nothing more, until it is asked what that one is about. */
const TITLES = `When the note names a book, a film, a show or music, go by what that one is about, from what you know of it, and say so as "happened". A tag for that fits it, however short the note is.

Example: the note "Watched Jaws.":
1. seaside, for anything about the sea
2. love stories, for romances
3. a film, a show, a book or music
{"happened":"they watched a film about a shark that hunts people off a beach","about":[1,3]}`;

/**
 * A tag for what is read, watched, heard or played, going by its purpose. Only
 * those are asked about what a title is about: a book on running is none of
 * "my runs and how far", and telling the model so did not help.
 */
const FOR_TITLES =
  /\b(?:books?|audiobooks?|novels?|read|reading|memoirs?|(?:auto)?biograph(?:y|ies)|(?:non-?)?fiction|sci-?fi|poe(?:ms?|try)|comics?|manga|stor(?:y|ies)|authors?|films?|movies?|watch(?:ed|ing)?|cinema|shows?|series|sitcoms?|documentar(?:y|ies)|tv|television|anime|cartoons?|music|albums?|songs?|listen(?:ed|ing)?|podcasts?|jazz|operas?|musicals?|horror|thrillers?|myster(?:y|ies)|whodunits?|rom-?coms?|romances?|comed(?:y|ies)|westerns?|fantasy(?! football)|classics|games?)\b/i;

/** So many can be picked from at once. */
const MOST_MEANT = 30;

/** `isTitled` when a book, a film or the like comes up in it. */
export const aboutRequest = (text: string, tags: readonly OwnTag[], isTitled = false): AssistantRequest => ({
  shape: "about",
  instructions: isTitled ? `${ABOUT}\n\n${TITLES}` : ABOUT,
  text: `<note>\n${text}\n</note>\n<things>\n${[...tags.map(({ name, about }) => `${name}, for ${about}`), ...EVERYDAY].map((one, at) => `${at + 1}. ${one}`).join("\n")}\n</things>`,
});

async function pickTags({ ask }: ReturnType<typeof asker>, text: string, from: readonly OwnTag[], isTitled: boolean): Promise<OwnTag[]> {
  const pick = async (some: readonly OwnTag[], byTitle: boolean) => {
    const its = some.length > 0 ? await ask(aboutRequest(text, some, byTitle), noteAbout).catch(orNothing) : null;
    return [...new Set(its?.reply.about)].flatMap((number) => some[number - 1] ?? []);
  };
  const isForTitles = ({ about }: OwnTag) => isTitled && FOR_TITLES.test(about ?? "");
  return [...(await pick(from.filter(isForTitles), true)), ...(await pick(from.filter((tag) => !isForTitles(tag)), false))];
}

/**
 * Which of these tags a note is about, each with the words of the entry it goes
 * on. The whole note says which: a sentence by itself is easily taken for
 * something else. Only then is each entry of it asked about those.
 */
async function meantTags(asking: ReturnType<typeof asker>, text: string, tags: readonly OwnTag[], parts: readonly string[], isTitled: boolean): Promise<NotedTag[]> {
  const pick = async (words: string, from: readonly OwnTag[]) => (await pickTags(asking, words, from, isTitled)).slice(0, MOST_TAGS);
  const picked = await pick(text, tags);
  if (parts.length < 2 || picked.length === 0) return picked.map(({ name }) => ({ words: text, tag: name }));
  const found: NotedTag[] = [];
  for (const words of parts) found.push(...(await pick(words, picked)).map(({ name }) => ({ words, tag: name })));
  // What only shows in all of it together goes where it begins.
  const nowhere = picked.filter(({ name }) => !found.some(({ tag }) => tag === name));
  return [...nowhere.map(({ name }) => ({ words: parts[0] ?? text, tag: name })), ...found];
}

// ---------------------------------------------------------------------------
// The second look, for the usual tags on long notes
// ---------------------------------------------------------------------------

/** A note this long speaks of more than one thing, and "the summer we worked at the marina" is from another time altogether. */
const LONG = 180;
const LONG_AGO = /\b(?:used to|years ago|back (?:in|when)|when (?:i|we) (?:was|were)|the (?:summer|winter|spring|fall|year) (?:that |when )?(?:i|we)|in (?:19\d\d|20[01]\d))\b/i;
const needsSecondLook = (text: string) => text.length > LONG || LONG_AGO.test(text);

/** What has to be true for a tag to be right. */
const STATEMENT: Record<string, string> = {
  gift: "Somebody was given a present, or the writer bought one.",
  work: "There was something at the writer's job.",
  health: "Somebody was sick, hurt or at a doctor.",
  exercise: "The writer worked out or did a sport.",
  travel: "The writer was away on a trip, or booked one.",
  home: "There was something with the place where the writer lives.",
  car: "There was something with the writer's car.",
  money: "The writer paid a bill or dealt with a bank.",
  pet: "There was something with the writer's pet.",
  cooking: "The writer cooked or baked something.",
  concert: "The writer heard live music, or got tickets for it.",
  sports: "The writer watched a game, or got tickets for one.",
  party: "The writer was at a party or a celebration.",
  holiday: "The writer celebrated a holiday or got ready for one.",
  news: "There was big news about somebody.",
};

const SECOND_LOOK = `Someone wrote a note about their day. After it come statements, numbered. Say for each one when it is true, going by the note:

- today: it happened on the day of the note.
- before: it happened at an earlier time, like in a memory, an old photo or a story from years ago.
- later: it is only a plan or an idea for another day.
- never: the note does not say this. A word for it only comes up, or it is about somebody else.

First copy the few words of the note that say it, as "words".`;

export const secondLook = (text: string, tags: readonly NotedTag[], aboutPhotos = false): AssistantRequest => ({
  shape: "when",
  instructions: aboutPhotos ? LOOKING_BACK : SECOND_LOOK,
  text: `<note>\n${text}\n</note>\n<statements>\n${tags.map(({ tag }, at) => `${at + 1}. ${STATEMENT[norm(tag)]}`).join("\n")}\n</statements>`,
});

/**
 * Words that a tag may be meant by. The model reads past some of them, so the
 * second look asks about those too. Only ones that seldom mean anything else:
 * a "game" is often one with cards, and a "job" somebody else's.
 */
/** What somebody makes in a kitchen, for "Made soup" without a word more. */
/** Those a present is for, where they go without a name: "brought us all a tin of toffees". */
const THEM = "(?:me|us|him|her|them|each other)(?: (?:all|both|each))?";
const SOME = "(?:an?|the|her|his|their|that|those|these|this|some|one|two|three|four|five|six|a couple of|\\d+)";
/** "Mom - slippers", "a scooter (Grandma)" or "a kite for Leo", as in a list of who gets what. Nobody is called Christmas. */
const LINE_OF_LIST =
  /(?:^|[\n,;.:])\s*[^\n,;.:()]{2,40}(?:\s[-–—]\s*|:\s|\s?\()[$£€]?[\p{L}\d]|\p{L} for (?!(?:Christmas|Xmas|Thanksgiving|Easter|Halloween|Hanukkah|Passover|Ramadan|Eid|Diwali|New Year|Valentine|(?:Mother|Father)s?['’]?s? Day|\p{L}+day|January|February|March|April|May|June|July|August|September|October|November|December)(?![\p{Ll}]))\p{Lu}\p{Ll}+/gu;
const FOR_WHICH = /\b(?:christmas|xmas|hanukkah|birthday|b-?day|turn(?:s|ed|ing) (?:\d+|\p{L}+(?:-\p{L}+)?)|wedding|(?:mother|father)s?['’]?s? day|thank[- ]?you['’]?s?)\b/iu;
/** Several of those under one of these days: "Christmas is done! Mom - slippers, Dad - a birdhouse". */
const whoGetsWhat = (text: string): string | undefined => (FOR_WHICH.test(text) && [...text.matchAll(LINE_OF_LIST)].length > 1 ? FOR_WHICH.exec(text)?.[0] : undefined);

/** On such a day there most often are presents, however they are told, but there need not be any. */
const A_DAY =
  /\b(?:christmas|xmas|boxing day|hanukkah|(?:birth|b-?)days?|(?:mother|father)s?['’]?s? day|valentine['’]?s?(?: day)?|anniversary|wedding|(?:baby|bridal) shower|graduation|turn(?:s|ed) (?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty(?:-\p{L}+)?)|\p{L}+['’]s \d+(?:st|nd|rd|th)(?! (?:st|street|ave|avenue|floor|grade)(?!\p{L}))|under the tree)(?!\p{L})/iu;

type Hint = RegExp | ((text: string) => string | undefined);
const HINTS: Record<string, Hint | Hint[]> = {
  work: /\b(?:my (?:boss|manager)|meetings|colleagues?|co-?workers?|promotion|the job in|job offer|deadline|(?:got|was|been) (?:laid off|fired)|gave (?:my )?notice|(?:night|graveyard|late|early|double|closing|opening) shift)\b/i,
  health: /\b(?:doctor|dentist|clinic|surgery|fever|flu|migraine|headache|prescription|antibiotics|stitches|sprained|sore throat)\b/i,
  exercise: /\b(?:(?:to|at) the gym|swam|laps|yoga|hiked|hiking|workout|worked out|kayak\p{L}*|skied|skiing|pickleball|tennis)\b/iu,
  travel: [
    /\b(?:our flight|my flight|flew|hotel|airbnb|landed|(?:road|weekend|friends?|family|girls['’]?|guys['’]?|ski|beach|camping|fishing) trip|unpacked)\b/i,
    // "Drove up to Duluth", "took the train to Milwaukee", but not "drove to Mom's".
    /\b(?:[Dd]rove|[Tt]ook (?:the|a) (?:\p{Ll}+ )?(?:train|bus|ferry|boat|plane)) (?:(?:up|down|over|out|all the way) )?to (?:the )?(?!(?:Mom|Mum|Dad|Grandma|Grandpa)(?!\p{L}))\p{Lu}\p{L}+(?![\p{L}'’])/u,
  ],
  home: /\b(?:landlord|plumber|electrician|furnace|radiator|water heater|leak\p{L}*|movers|(?:help(?:ed)? me|started|been|finished) pack(?:ing)?|the lease|boxes|the lobby|the laundry room|the stairwell|doorman|smoke (?:alarm|detector)|the super)\b/iu,
  car: /\b(?:mechanic|oil change|tires?|transmission|brakes|(?:my|our) car|the car (?:is|was|needs|broke|wouldn['’]?t|won['’]?t))\b/i,
  money: /\b(?:taxes|a loan|mortgage|refund)\b/i,
  pet: /\b(?:puppy|kitten|litter box|leash|the dog park)\b/i,
  cooking: [
    /\b(?:baked|baking(?! (?:shows?|competition|contest|sheets?|soda|powder|aisle)\b)|recipe|dough|from scratch|cooked)\b/i,
    new RegExp(`(?:^|[.!?\\n]\\s*|\\b[Ww]e |\\bI )[Mm]ade (?:(?:an?|some|the|my|our) )?(?:(?:big|huge|pot of|batch of) ){0,2}${DISHES}(?!\\p{L})`, "u"),
  ],
  concert: /\b(?:concerts?|recital|gig|encore|setlist|live music|the band|orchestra|quartet|choir|jazz (?:club|trio|band|set)|open mic)\b/i,
  sports: /\b(?:the game|playoffs?|overtime|innings?|touchdown|goal lead|quarterback|halftime|season opener)\b/i,
  // "Sarah's bday dinner", "Mom's 60th". What was bought for a birthday is no party.
  party:
    /\b(?:wedding|housewarming|baby shower|reception|costume|(?:birthday|christmas|office|dinner|surprise) party|(?:birthday|b-?day) (?:for|dinner|lunch|brunch|drinks|bash)|(?<!\bfor )\p{L}+['’]s (?:(?:\d+\p{L}* )?(?:birthday|b-?day)(?! (?:is|was|present|gift|card|cake|in|on)\b)|\d+(?:st|nd|rd|th)(?! (?:st|street|ave|avenue|floor|grade)\b)))(?!\p{L})/iu,
  // "Bought Mark those coasters again", "got the book from Chloe".
  gift: [
    new RegExp(
      `\\b(?:bought|got|g(?:av|va)e|sent|mailed|brought|knit(?:ted)?) (?!(?:me|us|myself|ourselves|everybody|everyone|people|up|home|in|out|back|there|it|to|off|on|all|into|over|down|away|with|at|from|for|the|an?|my|some|so|very|really|only|just|around|through|thru|past|lost|stuck|sick) )(?:(?:aunt|uncle|cousin) )?\\p{L}+ (?:an?|the|that|those|these|this|my|our|some|two|three|four|\\d+) (?!${NO_PRESENT}|${EATEN})`,
      "iu",
    ),
    // Names have a capital here: "got a cheap one from the shop" came from nobody.
    new RegExp(`\\b[Gg]ot (?:the|that|those|these|this|an?) (?!${NO_PRESENT})[^.!?\\n]{2,40} from (?:(?:[Aa]unt|[Uu]ncle|[Cc]ousin) \\p{L}+|[Mm][ou]m|[Dd]ad|[Gg]rand(?:ma|pa)|\\p{Lu}\\p{L}+)(?![\\p{L}'’])`, "u"),
    /\b(?:sent|brought|mailed|left) (?:(?:me|us) )?(?:flowers|a (?:card|care package|package|bouquet)|chocolates)\b/i,
    // "Left us a basket of tomatoes", but not "made us a curry" or "gave me a ride".
    new RegExp(`\\b(?:g(?:av|va)e|giv(?:es|ing)|slipped|handed|sent|mailed|br(?:ought|ing)|left|got|bought|made|built|knit(?:ted)?|crocheted|sewed|sewn|wove|carved|painted|welded|beaded|baked) ${THEM} (?:${SOME} |(?=[$£€]))(?!${NO_PRESENT}|${EATEN})`, "iu"),
    new RegExp(`\\bg(?:av|va)e (?:me|us) (?:n|and|&|\\+) \\p{L}+ (?!${NO_PRESENT})`, "iu"),
    // "Eric got me socks", "she sent us lilies".
    new RegExp(`\\b(?:g(?:av|va)e|sent|brought|got|bought) ${THEM} (?!(?:thr(?:ough|u)|across|towards|directions|instructions|hives|chills|goosebumps|this|his|yes)(?!\\p{L})|${NO_PRESENT}|${EATEN})(?:\\p{L}+ )?(?!${NO_PRESENT}|${EATEN})\\p{L}{2,}s(?!\\p{L})`, "iu"),
    /\bsent (?:me|us|him|her|them|\p{Lu}\p{L}+) (?:home|off|away|back) with\b/u,
    /\b(?:got|bought|ordered|found|picked (?:up|out)|knit(?:ted)?|wrapped|mailed) [^.!?,\n]{2,40} for (?:my \p{L}+|m[ou]m|mama|dad|papa|gran(?:dma|dpa|ny)?|nana?|lola|sis|bro)(?!\p{L})/iu,
    /\b(?:secret santa|white elephant|yankee swap|(?:gift|present) (?:exchange|swap)|drew names|chipped in|(?:threw|chucked|pitched) in (?:for|on|to (?:buy|get))|clubbed together|went in (?:together )?on (?!(?:(?:the|an?|my) )?(?:bus|train|tram|subway|metro|foot|time|weekend|\p{L}+day)(?!\p{L}))|thank[- ]?you (?:letters?|notes?|cards?)|thank[- ]?yous|(?<!long[- ])haul|loot|stocking stuffers?|unwrapp(?:ed|ing)|gift cards?|(?:presents?|gifts?) (?:for|from)|(?:birthday|christmas|xmas|wedding|farewell|goodbye|graduation|housewarming) (?:presents?|gifts?)|(?:christmas|xmas|holiday|birthday|b-?day) (?:sho[p]{1,2}ing|list|money|box|parcel|package)|(?:package|parcel|box) (?:to|from) \p{L}+|wants (?:me|us) to have)\b/iu,
    /\bwith (?:an?|some|two|three) [^.!?\n]{2,60} for (?:me|us)\b/i,
    // "Opened Mum's parcel", "a box of clementines with a note from Mrs. Lund".
    /\b(?:(?:opened|unpacked|unwrapped|tore (?:into|open)) [^.!?\n]{0,30}\b(?:parcel|package|box(?:es)?)|(?:\p{L}+['’]s|care) (?:parcel|package)|with a (?:\p{L}+ )?(?:note|card) from)(?!\p{L})/iu,
    whoGetsWhat,
    // "There was a jar of beets on our step", "a basket of pears from the client", "my neighbor brings me bread".
    /\b(?:on (?:the|my|our) (?:front |back )?(?:door)?(?:steps?|porch|stoop|mat)|(?:basket|hamper|bouquet) (?:of|from)|(?:brings?|gives?|sends?|buys?) (?:me|us) (?:an?|some|two|three|flowers|bread))(?!\p{L})/iu,
    /\b[Ww]rapped (?:up )?(?:an?|the|his|her|their|some|my|two|three) [^.!?\n]{2,40}? for (?:(?:Mrs?|Ms|Dr)\. )?\p{Lu}\p{L}+/u,
    A_DAY,
  ],
  holiday: /\b(?:christmas|xmas|thanksgiving|halloween|easter|hanukkah|passover|ramadan|eid|diwali|new year['’]?s|fourth of july|valentine['’]?s|labor day|memorial day)\b/i,
  news: /\b(?:is engaged|got engaged|pregnant|passed away|getting married|laid off|had (?:the|a|her) baby)\b/i,
};

const signOf = (hints: Hint | Hint[], text: string) => [hints].flat().reduce<string | undefined>((found, hint) => found ?? (typeof hint === "function" ? hint(text) : hint.exec(text)?.[0]), undefined);
export const hinted = (text: string): NotedTag[] =>
  Object.entries(HINTS).flatMap(([tag, hints]) => {
    const said = signOf(hints, text);
    return said ? [{ words: said, tag }] : [];
  });

/** Tickets and a deposit are something done that day, for another one. */
const BOOKED = /\b(?:tickets?|deposit|book(?:ed|ing)|reserv\p{L}+|flights?|signed (?:me |us )?up|appointment)\b/iu;

/** Getting ready for a holiday is part of it, and whether to take a job is about work, whenever that would be. */
const ALSO_BEFOREHAND = new Set(["gift", "holiday", "work", "money", "news"]);

/** "Saw them last night" is what the note is about, whatever day that was. */
const JUST_BEFORE = /\b(?:last (?:night|week|weekend)|yesterday|the other (?:day|night)|this (?:morning|week|weekend)|earlier today|(?:on|last) (?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i;

/** Whether a tag is right after all, going by the second look and the note itself. */
export function holds({ words, tag }: NotedTag, said: Pick<SaidWhen, "when" | "words">, text = ""): boolean {
  if (said.when === "before") return JUST_BEFORE.test(said.words) || (JUST_BEFORE.test(text) && !LONG_AGO.test(text) && text.length <= LONG);
  return said.when === "today" || (said.when === "later" && (ALSO_BEFOREHAND.has(norm(tag)) || BOOKED.test(words) || BOOKED.test(said.words)));
}

// ---------------------------------------------------------------------------
// Rules, for the tags that every log begins with
// ---------------------------------------------------------------------------

const COMMUTE = /\b(?:(?:on (?:the|my) |the |my )?way (?:to|from|home from|back from) work|(?:to|from|after|before|home from|late for|left|leaving|until) work)\b/gi;
const JOB = /\b(?:work(?:ed|ing|s|place)?|job|office|boss|manager|meetings?|colleagues?|co-?workers?|clients?|project|shift|interview|raise|promotion)\b/i;
/** "My sister Nora made the cake": somebody else did. */
const BY_OTHERS = /(?:\b(?:she|he|they)|\b(?:my|our|his|her) \p{Ll}+(?: \p{Lu}\p{L}+)?|(?<![\p{L}])(?!(?:I|We|Then|Finally|Also|And|So|Just)\b)\p{Lu}\p{L}+)\s+(?:made|baked|cooked|grilled|brought|ran|swam|hiked)\b/u;
const BY_ME = /\b(?:I|we|We)\s+(?:\p{Ll}+ly |also |then |just |finally )*(?:made|baked|cooked|grilled|ran|swam|hiked)\b/u;
/** "Mom's lasagna" on the table is hers. "Made Grandma's soup" is not. */
const THEIR_DISH = /(?:\b(?:mom|mum|dad|grandma|grandpa|nana)|(?<!\p{L})\p{Lu}\p{L}+)['’]s \p{Ll}+/iu;
const COOKED = /\b(?:made|making|baked|baking|cooked|cooking|grilled|recipe|from scratch)\b/i;
/** "Mum called, stressed about work": hers. Without a word like "my boss" it could be anyone's. */
const ON_THE_PHONE = /\b(?:call(?:ed)?|phoned|rang|phone|chat(?:ted)?|texted|caught up)\b/i;
const MY_JOB = /\b(?:I|my|our|boss|manager|meetings?|colleagues?|co-?workers?|clients?|project|office|interview|raise|promotion)\b/i;
/** "It's Mom's 70th birthday" tells of no present. */
const ONLY_WHOSE = /^\P{L}*(?:(?:it['’]?s|it was|today(?: is| was|['’]s)?)\s+)?(?:(?:my|our)\s+)?[\p{L}'’]+\s+(?:\d+(?:st|nd|rd|th)\s+)?(?:birthday|b-?day)\P{L}*$/iu;
const MAYBE = /\b(?:might|maybe|perhaps|could|should|thinking (?:of|about)|ideas?|wants?(?! (?:me|us) to have)|wish(?:es)?|if only|need(?:s)? to|have to)\b/i;
/** "Might make my mother a step stool", "a teapot? She has nine": that is no present yet. In "a lamp from Omar, socks with no name on them??" only the socks are in question. */
const isIdea = (words: string) => MAYBE.test(words) || (words.includes("?") && !/\bfrom \p{L}/iu.test(words.replace(/[^.,:;!?\n]*\?/g, "")));
const HANDED_OVER = /\b(?:g(?:av|va)e|got|bought|ordered|found|made|built|sent|mailed|brought|wrapped|picked (?:up|out)|knit(?:ted)?)\b/i;
/** What was lent, thought of or caught is no present, whatever it was given with. */
const NOT_GIVEN = (words: string) => (/\b(?:lent|loaned|borrow(?:ed|s)?)\b/i.test(words) && !HANDED_OVER.test(words)) || (isIdea(words) && !HANDED_OVER.test(words)) || GAVE_NO_PRESENT.test(words);
/** "Picked up the suit for Colin's wedding": to wear it there. */
const TO_WEAR = /\b(?:suit|tux(?:edo)?|dress(?:es)?|gown|sari|outfit|costume|heels|shoes|tie) for (?:my |our )?\p{L}+(?: \p{L}+)?['’]?s (?:\p{L}+ )?(?:wedding|party|graduation|funeral|reception|prom)\b/iu;
/** "Card from the Abbotts in the mail", "picked up the package for Mrs. Lund", "the candles would not light", "forty parcels and none for me". */
const COMES_WITH_THE_DAY = /^(?:an? |the |got an? )?(?:(?:christmas|xmas|birthday|holiday|thank[- ]you) )?cards? (?:from|came|arrived)(?!\p{L})[^$£€]*$|\bpicked up (?:an?|the|his|her|their|some) (?:package|parcel|mail|post)(?!\p{L})|\b(?:candles|balloons|decorations|groceries|shopping list)(?!\p{L})|^\d+ (?:packages|parcels|boxes)(?!\p{L})|\b(?:not one|none|nothing)(?: of (?:them|it|those))? (?:(?:was|were|is) )?for (?:me|us)(?!\p{L})/iu;
/** "I bought only soup", "the cake was supposed to be a fox" */
const TO_EAT = new RegExp(`(?<!\\p{L})${EATEN}`, "iu");
/** How the sentence goes on behind some words of it: "I saw a teapot", and then ", maybe for Ruth?". */
const goesOn = (text: string, words: string) => (words !== "" && !/[.!?]$/.test(words) && text.includes(words) ? (text.slice(text.indexOf(words) + words.length).split(/[.!\n]/)[0] ?? "").slice(0, 40) : "");
/**
 * Whether the words that were copied for a present say nothing of one, where
 * only the day of a note speaks for it: "Sarah's bday tonight", "still have to
 * get that cabin for Mom's birthday".
 */
const isOnlyTheDay = (text: string, { words, when }: Pick<SaidWhen, "when" | "words">) =>
  signOf([HINTS.gift ?? []].flat().filter((hint) => hint !== A_DAY), text) === undefined &&
  (SOUNDS_LIKE.gift?.(words) ||
    !/\p{L}{3}/u.test(words.replace(new RegExp(A_DAY, "giu"), "").replace(/(?<!\p{L})(?:happy|merry|today|tonight|he|she|they|was|for \p{L}+|\p{L}+['’]s)(?!\p{L})/giu, "")) ||
    isIdea(words + goesOn(text, words.trim())) ||
    TO_WEAR.test(words) ||
    COMES_WITH_THE_DAY.test(words) ||
    (TO_EAT.test(words) && !/\b(?:presents?|gifts?)\b/i.test(words)) ||
    (when === "later" && !HANDED_OVER.test(words)));
const GAVE_NO_PRESENT = new RegExp(`\\bg(?:av|va)e ${THEM} (?:(?:${SOME}|my|our) )?(?:\\p{L}+['’]s )?${NO_PRESENT}`, "iu");
/** What only sounds like it, going by the words that were copied for it. */
const SOUNDS_LIKE: Record<string, (words: string) => boolean> = {
  cooking: (words) => (BY_OTHERS.test(words) && !BY_ME.test(words)) || (THEIR_DISH.test(words) && !COOKED.test(words)),
  home: (words) => /\b(?:she|he|they) (?:needs?|wants?|has|have)\b/i.test(words) && !/\b(?:i|we|my|our|me|us)\b/i.test(words),
  exercise: (words) => BY_OTHERS.test(words) && !BY_ME.test(words),
  work: (words) => (words.replace(COMMUTE, "") !== words && !JOB.test(words.replace(COMMUTE, ""))) || (ON_THE_PHONE.test(words) && !MY_JOB.test(words)),
  health: (words) => /\bsick (?:of|and tired of)\b/i.test(words),
  gift: (words) => (/\b(?:my|our)sel(?:f|ves)\b/i.test(words) && !/\b(?:presents?|gave|for (?:his|her|their))\b/i.test(words)) || NOT_GIVEN(words) || (/^(?:i |we )?(?:just |all )?(?:called|phoned|rang|texted|visited|wished|sang)\b/i.test(words) && !HANDED_OVER.test(words)) || ONLY_WHOSE.test(words),
  car: (words) => /\b(?:bikes?|bicycle|scooter|stroller)\b/i.test(words) && !/\bcar\b/i.test(words),
  party: (words) => /\b(?:neighbou?rs?|upstairs|downstairs|next door)\b/i.test(words) && !/\b(?:we|i|us|me|invited)\b/i.test(words),
};

const GOT = "(?:got|gave|give|giving|bought|found|ordered|knit(?:ted)?|sent|mailed|picked (?:out|up)|wrapp(?:ed|ing)|brought|chipped in)";
const OCCASION = "(?:birthday|bday|b-day|christmas|xmas|hanukkah|anniversary|graduation|wedding|retirement|valentine['’]?s(?: day)?|(?:mother|father)['’]?s['’]? day)";
/** "Got Mom a blanket for Christmas", "wrapped the presents": there is no other way to take it. */
const PRESENT = new RegExp(
  `\\b${GOT}\\b[^.!?\\n]*\\b(?:for (?:his|her|their|our|\\p{L}+['’]s?) (?:\\p{L}+ |\\d+\\p{L}* )?${OCCASION}|(?:birthday|christmas|wedding|goodbye|farewell) (?:presents?|gifts?))\\b|\\b${GOT} (?!myself|ourselves)(?:\\p{L}+ ){1,2}an? [^.!?\\n]*\\bfor ${OCCASION}\\b|\\bwrapp(?:ed|ing) (?:\\p{L}+['’]?s? ){0,3}(?:presents?|gifts?)\\b|\\bflowers for (?!myself|ourselves|the )\\p{L}+`,
  "iu",
);

/** What people get for a birthday that is no present: "the table for his birthday dinner". */
const FOR_THE_DAY = /\b(?:cake|candles|balloons|decorations|table|reservations?|dinner|lunch|brunch|food|drinks|groceries|party)\b/i;

/** Whoever says thank you for something was given it: "Thank-you notes: Grandma for the quilt, Eric (headphones)". */
const THANKS_FOR = /\bthank[- ]?you(?:['’]?s| (?:letters?|notes?|cards?))\b[^\n]*?(?:\(\p{L}| for (?:the|an?|her|his|their|my|our|all the)\b)/iu;

/** Whoever goes to the vet goes there with an animal. */
const VET = /\b(?:the|our|a|her|his|emergency) vet\b/i;

/** Tags that a note says outright, whatever the model made of it. */
function plainly(text: string): NotedTag[] {
  const present = PRESENT.exec(text);
  const isPresent = present !== null && !FOR_THE_DAY.test(present[0]) && !TO_WEAR.test(present[0]) && !FOR_THE_DAY.test(/^\s+\p{L}+/u.exec(text.slice(present.index + present[0].length))?.[0] ?? "");
  const thanks = THANKS_FOR.exec(text);
  const vet = VET.exec(text);
  return [...(isPresent ? [{ words: present[0], tag: "gift" }] : thanks ? [{ words: thanks[0], tag: "gift" }] : []), ...(vet ? [{ words: vet[0], tag: "pet" }] : [])];
}

/** More than this on one note says nothing about it any more. */
const MOST_TAGS = 3;

const close = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Which part of a note a tag is on: the one that has the words for it. "Dentist
 * at nine. Lunch with Dana." is two entries, and only one of them is about your
 * health. None, when no part has any of them.
 */
export function partOfTag({ words: said }: NotedTag, parts: readonly { title: string | null; words: string; names: readonly string[] }[]): number {
  if (parts.length === 1) return 0;
  const whole = parts.findIndex((part) => part.words !== "" && part.words === said);
  if (whole >= 0) return whole;
  const its = words(said).filter((word) => !SMALL.has(word));
  const scores = parts.map((part) => {
    const own = words([part.title ?? "", ...part.names].join("\n"));
    const shared = words(part.words);
    return (part.words !== "" && close(part.words).includes(close(said)) ? 1 : 0) + its.filter((word) => own.includes(word)).length * 2 + its.filter((word) => shared.includes(word)).length / Math.max(its.length, 1);
  });
  const best = Math.max(...scores);
  return best > 0 ? scores.indexOf(best) : -1;
}

/** Nothing, when nothing can be made of an answer. */
const orNothing = (problem: AssistantProblem) => {
  if (!problem.invalid) throw problem;
  return null;
};

/** The tags of a note, each with the words that say so. One that comes to several entries has the words of each as its parts. `isTitled` when a book, a film or the like comes up in it. */
export async function whichTags(
  assistant: Assistant,
  text: string,
  own: readonly OwnTag[],
  transcript: StoredExchange[] = [],
  { parts = [], aboutPhotos = false, isTitled = false }: { parts?: readonly string[]; aboutPhotos?: boolean; isTitled?: boolean } = {},
): Promise<NotedTag[]> {
  const asking = asker(assistant, transcript);
  const { ask } = asking;
  const asMeant = await meantTags(asking, text, own.filter(isMeant).slice(0, MOST_MEANT), parts, isTitled);
  const known = [...own.filter((tag) => isOpen(tag) && !isOver(tag)), ...startersIn(own)];
  const answer = await ask(tagRequest(text, own), notedTags).catch(orNothing);
  const plain = plainly(text);
  const said = [...plain, ...(answer?.reply.tags ?? [])].flatMap(({ words, tag }) => {
    const its = known.find(({ name }) => norm(name) === norm(tag.replace(/^#/, "")));
    return its && !SOUNDS_LIKE[norm(its.name)]?.(words) ? [{ words, tag: its.name }] : [];
  });
  const first = said.filter(({ tag }, at) => said.findIndex((one) => one.tag === tag) === at);
  const mine = byUse(own).filter(({ name }, at) => at < OFTEN || first.some(({ tag }) => tag === name));
  const fitting = mine.length > 0 ? await ask(fitRequest(text, mine), fittingTags).catch(orNothing) : null;
  const fits = new Map(mine.map(({ name }, at) => [name, fitting?.reply.tags.find(({ number }) => number === at + 1)]));
  /** "Drove up to Duluth" that has a tag "trip" of theirs needs no "travel" besides. */
  const isCovered = (words: string) => first.some((one) => fits.has(one.tag) && fits.get(one.tag)?.fits !== false && close(one.words).includes(close(words)));
  const missed = hinted(text).flatMap(({ words, tag }) => {
    const its = known.find(({ name }) => norm(name) === tag);
    return its && !first.some((one) => one.tag === its.name) && !isCovered(words) ? [{ words, tag: its.name }] : [];
  });
  const found = [...first, ...missed];
  const unsure = [...(needsSecondLook(text) ? first.filter(({ tag }) => STATEMENT[norm(tag)] !== undefined && !plain.some((one) => one.tag === tag)) : []), ...missed];
  const looked = unsure.length > 0 ? await ask(secondLook(text, unsure, aboutPhotos), saidWhen).catch(orNothing) : null;
  const wrong = new Set(
    unsure.filter((one, at) => {
      const its = looked?.reply.statements.find(({ number }) => number === at + 1);
      if (!its) return missed.includes(one);
      const isGift = norm(one.tag) === "gift";
      if (isGift && missed.includes(one) && (NOT_GIVEN(its.words) || isOnlyTheDay(text, its))) return true;
      // Of three presents in a note one may have been given long before, and the tag is right for the others.
      const others = said.filter(({ tag, words }) => tag === one.tag && !close(words).includes(close(its.words)) && !close(its.words).includes(close(words)));
      const isOneOfThem = others.length > 0 && others.length < said.filter(({ tag }) => tag === one.tag).length;
      const isMore = isGift && its.words.trim() !== "" && text.includes(its.words) && hinted(text.replace(its.words, " … ")).some(({ tag }) => tag === "gift");
      return !holds(one, its, text) && !(its.when === "before" && (isOneOfThem || isMore));
    }),
  );
  const theirs = [...fits].flatMap(([tag, its]) => (its?.fits && !first.some((one) => one.tag === tag) ? [{ words: its.tells, tag }] : []));
  const others = [...found.filter((one) => fits.get(one.tag)?.fits !== false && !wrong.has(one)), ...theirs].sort((a, b) => Number(fits.has(b.tag)) - Number(fits.has(a.tag)));
  return [...asMeant, ...others.slice(0, Math.max(0, MOST_TAGS - new Set(asMeant.map(({ tag }) => tag)).size))];
}

/**
 * Which of some tags belong on what was written before they were there, asked
 * the way it would be of a note of today. `own` is every tag there is: the ones
 * with a purpose are told apart by each other.
 */
export async function whichFit(assistant: Assistant, text: string, tags: readonly string[], own: readonly OwnTag[], { isTitled = false } = {}, transcript: StoredExchange[] = []): Promise<string[]> {
  const isAsked = ({ name }: OwnTag) => tags.some((one) => norm(one) === norm(name));
  const meant = own.filter(isMeant).sort((a, b) => Number(isAsked(b)) - Number(isAsked(a))).slice(0, MOST_MEANT);
  const picked = meant.some(isAsked) ? await pickTags(asker(assistant, transcript), text, meant, isTitled) : [];
  const others = own.filter((tag) => isAsked(tag) && isOpen(tag));
  const found = others.length > 0 ? await whichTags(assistant, text, others, transcript) : [];
  return [...picked.filter(isAsked), ...others.filter(({ name }) => found.some(({ tag }) => tag === name))].map(({ name }) => name);
}
