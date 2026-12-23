import { type ExtractedEntry, type ExtractedLink, type ExtractedNote, type LinkRole, ratingIn, type SAID_MEDIA, type WorkMedium } from "@clio/schema";
import { BLANK, meant, namesOf } from "./fromPhotos.ts";
import { literally, norm, SMALL, words } from "./match.ts";
import type { LogNames } from "./oldNote.ts";
import { reactionSaid } from "./reaction.ts";
import { isSaid } from "./reply.ts";

/**
 * What a small model gets wrong about old notes, put right from the note's own
 * words: a film that was only talked about was not watched, somebody else's
 * book was not read, and "a Thai place downtown" is no name to look up later.
 */

export const sentencesOf = (text: string) => text.split(/\n+/).flatMap((line) => line.split(/(?<=[.!?…]["”'’)]*)(?<!\b(?:Mrs?|Ms|Dr|St|Prof|vs)\.)\s+(?=\S)/)).map((sentence) => sentence.trim()).filter(Boolean);

type Medium = (typeof SAID_MEDIA)[number];

/** Every place a name stands in the note, with what is before and after it in its sentence. */
function standsIn(told: string, name: string): { before: string; its: string; after: string; next: string }[] {
  const parts = words(name);
  if (parts.length === 0) return [];
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${name.trim().split(/\s+/).map(literally).join("\\s+")}(?![\\p{L}\\p{N}])`, "giu");
  const sentences = sentencesOf(told);
  return sentences.flatMap((sentence, at) => [...sentence.matchAll(pattern)].map((found) => ({ before: sentence.slice(0, found.index), its: found[0], after: sentence.slice(found.index + found[0].length), next: sentences[at + 1] ?? "" })));
}

// ---------------------------------------------------------------------------
// Films, books and the like
// ---------------------------------------------------------------------------

const TALK_BEFORE =
  /\b(?:discuss(?:ed|ing|ion)?|(?:talk(?:ed|s|ing)?|chat(?:ted|ting)?|argued|debated|raved|raving|gushed|rambled)(?: \w+)? (?:about|over)|mention(?:ed|s|ing)?|recommend(?:ed|s|ation)?|suggest(?:ed|s)?|told (?:me|us) about|like (?:in|watching|reading)|remind(?:ed|s) me of|copy of|trailers? (?:for|of)|reviews? (?:of|for)|poster|based on|bought|gave|got (?:her|him|them)|brought|tickets (?:to|for)|waiting for|heard about)\b[^.;!?]*$/i;
const TALK_AFTER = /^["'”’]?\s*(?:trailers?|posters?|soundtrack|tickets|merch|reviews?|costume|theme|quotes?|blog|site|website)\b/i;
const THEIRS = /\b(?:he|she|they)(?:['’]s|['’]re|['’]ll| is| are| was| were| will)?\s+(?:\w+ly |now |also |still |just |must |should |wants? to |wanted to |has to |have to |needs? to |might |going to |plans? to )*(?:(?:re-?)?read(?:ing|s)?|watch(?:ing|es|ed)?|see|saw|play(?:ing|s|ed)?|listen(?:ing|s|ed)?(?: to)?|finish(?:ed)?|start(?:ed)?|loves?|hates?|into|obsessed with)\b[^.;!?]*$/i;
const DID_IT = /^(?:(?:i|we|so|then|finally|and)\s+)*(?:saw|watched|read|finished|started|loved|tried|played|heard)\s+(?:it|both|them)\b/i;

/** "Olivia Colman acted circles around everyone": somebody in it, and not what it is called. */
const ACTS = /^(?:\s+(?:\p{L}+ly |also |just |really )*(?:acted|acts|starred|stars (?:as|in)|directed|directs|narrated|narrates|sang|sings|(?:played|plays) (?:the|an?|her|his|him)\b(?! (?:first|second|last|third) ))|['’]s?\s+(?:performance|acting|voice|accent|character|cameo)\b)/iu;

/** "Best show this year" and "That movie we saw": words about something, and not what it is called. */
const NO_TITLE = /^(?:(?:the |my |our )?(?:best|worst|greatest|funniest|saddest|weirdest)|that|this|another|some)\s+(?:\p{Ll}+ )*(?:show|movie|film|book|game|song|album|concert|podcast|episode|series|thing)s?(?:\s+(?:\p{Ll}+|I|\d+))*$/iu;
const PLAYED = /\b(?:play(?:ed|ing)|rules|rounds?|won|lost|winn(?:er|ing)|losing|game night|came in (?:first|second|third|last))\b/i;

/** Whether the note says that you did something with it, and not only that it came up. */
function isDone(name: string, told: string, people: readonly string[], what: WorkMedium): boolean {
  if (NO_TITLE.test(name.trim()) && !new RegExp(`["“‘']${literally(name.trim())}`, "iu").test(told)) return false;
  const all = standsIn(told, name);
  const capitals = (told.match(/(?<=[\p{L},]\s)\p{Lu}\p{Ll}/gu) ?? []).length > 0;
  // "Dune: Part Two" for "Dune 2" is a title put right. "Cabin rental" for a cabin someone rented is made up.
  if (all.length === 0) return !capitals || words(name).some((word) => !SMALL.has(word) && standsIn(told, word).some(({ its }) => /[\p{Lu}\d]/u.test(its)));
  return all.some(({ before, its, after, next }) => {
    // "Brought her lilies": where names have capitals, a title without any is none.
    if (!/[\p{Lu}\d]/u.test(its) && !/["'“‘]\s*$/.test(before) && (capitals || /\b(?:an?|some|the most)\s+(?:\p{Ll}+\s+)?$/u.test(before))) return false;
    if (ACTS.test(after)) return false;
    if (DID_IT.test(next)) return true;
    // "Sam brought Catan and explained the rules": a game on the table, and not a present.
    if (what === "game" && /\bbrought\b[^.;!?]*$/i.test(before) && PLAYED.test(told)) return true;
    if (what === "game" && /\b(?:ran|run|running|walked|biked|swam)\b[^.;!?]*$/i.test(before)) return false;
    const byOther = people.some((person) => new RegExp(`(?<!(?:&|and|with|,)\\s+)${literally(person)}(?:['’]s)?\\s+(?:\\w+ly )?(?:is |was )?(?:(?:re-?)?read(?:ing|s)?|watch(?:ing|es|ed)|saw|finished|started)\\s[^.;!?]*$`, "iu").test(before));
    return !TALK_BEFORE.test(before) && !TALK_AFTER.test(after) && !THEIRS.test(before) && !byOther;
  });
}

// ---------------------------------------------------------------------------
// People and places
// ---------------------------------------------------------------------------

/** People without a name are not someone to look up later. */
const CROWD = new Set("family friends friend cousins cousin everyone everybody people guys gang crew team coworkers colleagues group kids siblings parents relatives neighbors neighbours roommates others classmates strangers someone".split(" "));
/** Words for somewhere, without its name: "that new Thai place downtown". */
const SOMEWHERE = new Set(
  "place spot restaurant bar cafe pub diner joint bistro bakery home house kitchen garden living dining room backyard yard balcony car train bus work office downtown uptown park beach store shop market supermarket street town city cinema theater theatre club venue gym school church lake airport hotel mall new little tiny small old fancy local nearby same usual night late quiet indie jazz thai italian chinese japanese korean indian mexican french greek vietnamese spanish burger burrito pizza pizzeria sushi taco ramen noodle coffee tapas condo apartment apt flat building basement attic garage lobby hallway porch deck patio couch bedroom bathroom stairs elevator parking lot hospital clinic pharmacy bank doctor dentist library pool center centre station museum hall path trail pantry field court rink stadium salon bakery no sign name own ours my parents neighbors neighbours next door corner block neighborhood neighbourhood river riverside lakefront waterfront boardwalk creek bridge woods forest mountain mountains hill hills campus farm farmers".split(" "),
);
const all = (name: string, set: ReadonlySet<string>) => words(name).every((word) => set.has(word) || SMALL.has(word));
export const isCrowd = (name: string) => all(name, CROWD);
/** "Taco Town" in capitals is a name. "Thai place" is not, nor is "Local Park" or "Italian Place down the street". */
export function isSomewhere(name: string, told: string): boolean {
  if (!all(name, SOMEWHERE)) return false;
  const { its, after } = standsIn(told, name)[0] ?? { its: name, after: "" };
  const isTitle = words(its).length > 1 && its.split(/\s+/).every((word) => /^\p{Lu}/u.test(word));
  return !isTitle || /\b(?:local|new|nearby|usual|same)\b/i.test(its) || /^\s*,?\s*(?:down|up|around|round|near|off|by|across|next to|on)\b/i.test(after);
}

const NOT_THERE_BEFORE = /\b(?:(?:talk(?:ed|ing)?|gossip(?:ed)?|chat(?:ted)?|heard|news|worried|thinking|dream(?:ed|t|ing)?) (?:about|of)|remind(?:s|ed)? me of|suspect(?:ed)?|guess(?:ed)?|(?:found out|heard|learned|turns out|apparently)(?: that)?|(?:gift|present|card)s? for|miss(?:ed|ing)?|recommended by|without|instead of|from)\s+(?:\p{L}+,? (?:and|&) )?$/iu;
const NOT_THERE_AFTER =
  /^\s*(?:(?:\w+ly |also )?(?:recommend(?:ed|s)|suggest(?:ed|s))|(?:wasn|isn)['’]t (?:there|here|with us|around|able|coming|invited|home|free|in\b|up for|feeling)|(?:couldn|can)['’]t(?=\s*(?:[.,;!?]|$)| (?:\w+ly )?(?:come|make|join|be\b|attend|get (?:away|off|out)))|didn['’]t (?:come|make|show|join)|cancel+ed|bailed|not there|(?:always |also |still |really )?(?:says|thinks|swears))\b/i;
const FROM_THEM = /\b(?:call|visit|text|message|email|letter)\s+from\s+$/i;

/** Whether the note only speaks of someone: "Chloe wasn't there", "Liam recommended Parasite". */
function onlySpokenOf(name: string, told: string): boolean {
  const stands = standsIn(told, name);
  return stands.length > 0 && stands.every(({ before, after }) => (NOT_THERE_BEFORE.test(before) && !FROM_THEM.test(before)) || NOT_THERE_AFTER.test(after));
}

const CALLED = /\b(?:call(?:ed|s)?|phoned?|rang|on the phone)\b/i;
const VIDEO = /\b(?:facetime[ds]?|zoom(?:ed)?|skyped?|video (?:call|chat))\b/i;
const WROTE = /\b(?:text(?:ed|s|ing)?|messaged|e-?mail(?:ed|s)?|dm['’]?d|wrote (?:an? )?(?:letter|note|message))\b/i;
const MET = /\b(?:met|saw|seen|visit(?:ed)?|came|dropped|stopped|ran into|bumped into|hung|hang(?:ing)? out|stay(?:ed)?|with us|took|hosted|picked|breakfast|brunch|lunch|dinner|supper|coffee|drinks|party|bday|b-day|birthday|wedding|funeral|reunion|date|picnic|hike[ds]?|walk(?:ed)?|trip|gathering|gig|concert|movie|visiting|joined|there|over|house|place|home)\b/i;

/** How you were with someone, going by the sentence that names them. Null when it does not say. */
function mediumOf(name: string, told: string, given: Medium | null, isOut: boolean): Medium | null {
  const about = standsIn(told, name).map(({ before, its, after }) => `${before}${its}${after}`);
  const afar = about.find((sentence) => (VIDEO.test(sentence) || CALLED.test(sentence) || WROTE.test(sentence)) && !MET.test(sentence));
  if (afar) return VIDEO.test(afar) ? "video" : CALLED.test(afar) ? "call" : "message";
  if (given === "in_person" || (given === null && (isOut || about.some((sentence) => MET.test(sentence))))) return "in_person";
  // Only the note can say that it was a call.
  return given !== null && about.some((sentence) => VIDEO.test(sentence) || CALLED.test(sentence) || WROTE.test(sentence)) ? given : isOut ? "in_person" : null;
}

/** Whether the note writes names in capitals at all, so that something without any is none: "two brothers from Omaha". */
const hasCapitals = (told: string) => /(?<=[\p{L},]\s)\p{Lu}\p{Ll}/u.test(told);
const isLower = (name: string, told: string) => {
  const stands = standsIn(told, name);
  return stands.length > 0 && hasCapitals(told) && stands.every(({ its }) => /^\p{Ll}/u.test(its));
};
/** "Two brothers from Omaha", "the guy who opened the door": someone without a name. */
const isNobody = (name: string, told: string, log: LogNames) => isLower(name, told) && !new RegExp(`^(?:my |our )?${RELATIVE}`, "iu").test(name.trim()) && meant(name, log.people).length === 0;
/** "The donation center", "the dog park": what sort of place it was, and not what it is called. */
const isSortOf = (name: string, told: string) => isLower(name, told) && !/[\p{Lu}\d]/u.test(standsIn(told, name)[0]?.its ?? "") && SOMEWHERE.has(words(name).at(-1) ?? "");

const RELATIVE = "(?:mom|mum|dad|mama|papa|grandma|grandpa|granny|nana|(?:aunt|auntie|uncle|cousin|tía|tío|grandma|grandpa)\\s+\\p{Lu}\\p{L}+)";
/** "His mom's van", "Hannah's dad": in somebody else's family, and not in yours. */
function isTheirs(name: string, told: string): boolean {
  const stands = standsIn(told, name);
  return stands.length > 0 && new RegExp(`^${RELATIVE}$`, "iu").test(name.trim()) && stands.every(({ before }) => /(?:\b(?:his|her|their|your)|\p{L}['’]s?)\s+$/iu.test(before));
}
/** "Zion, the Narrows", "Lisbon, 2016", "Rome, day two": a note that begins with where it was. */
const HEADING =
  /^(\p{Lu}[\p{L}'’.-]*(?:\s\p{Lu}[\p{L}'’.-]*)*),\s+(?:the \p{Lu}|(?:19|20)\d\d\b|(?:in )?(?:early |late )?(?:spring|summer|fall|autumn|winter|January|February|March|April|May|June|July|August|September|October|November|December)\b|(?:first |second |third |last )?(?:day|night|morning)\b(?!\s+(?:before|after|of|he|she|they|we|i)\b))/u;
const isWhereItWas = (name: string, told: string, log: LogNames) => sentencesOf(told).some((sentence) => norm(HEADING.exec(sentence)?.[1] ?? "") === norm(name)) && meant(name, log.people).length === 0;
/** "Dana's", "Mom's place", "at Grandma's": somewhere that is a person's home. */
const HOME_OF = /^(.+?)['’]s?(?:\s+(?:house|place|home|apartment|apt|flat|parents['’]? (?:house|place)))?$/iu;

/** Whose home a place is, when it is one: "Mum and Dad's". "Joe's" is a restaurant unless you know a Joe. */
export function homeOf(place: string, log: LogNames): string[] {
  const owner = HOME_OF.exec(place.trim())?.[1];
  if (!owner || !/['’]/.test(place) || meant(place, log.places).length > 0) return [];
  const owners = owner.split(/\s+(?:and|&)\s+/i);
  const isKnown = owners.every((one) => meant(one, log.people).length > 0 || new RegExp(`^${RELATIVE}$`, "iu").test(one));
  return isKnown || /\s(?:house|place|home|apartment|apt|flat)$/i.test(place) ? owners : [];
}

/** The relatives and the people in the log whose visit or company the note tells of in so many words, whatever the model made of it. */
function seenIn(told: string, log: LogNames): { name: string; wasThere: boolean }[] {
  const known = log.people.flatMap(namesOf).flatMap((name) => [name, name.split(" ")[0] ?? ""]).filter((name) => name.length > 2).map(literally);
  const who = [RELATIVE, ...known].join("|");
  const seen = new RegExp(`\\b(?:visit(?:ed|ing|s)?(?: (?:to|with|from))?|saw|met|with|called|call (?:with|from)|chat with)\\s+(${who})(?![\\p{L}'’])`, "giu");
  const together = new RegExp(`${BEGINS}(?:(${who})\\s+(?:and|&)\\s+(?:i|me)|(?:i|me)\\s+(?:and|&)\\s+(${who}))\\s+${WE_DID}`, "giu");
  const did = new RegExp(`(?<![\\p{L}])(${who})\\s+(?:made|brought|cooked|baked|grilled|came|visited|hosted|joined|stopped by|dropped by|showed up|was there|were there|took (?:me|us)|picked (?:me|us) up|drove|fell asleep|danced|helped (?:me|us)|hugged)\\b`, "giu");
  return [
    ...[...told.matchAll(seen)].map(([, name = ""]) => ({ name, wasThere: false })),
    ...(WITH_PARENTS.test(told) ? [...told.matchAll(PARENT)].map(([name]) => ({ name, wasThere: true })) : []),
    ...[...told.matchAll(did), ...told.matchAll(DOING), ...told.matchAll(TURNED), ...told.matchAll(together), ...told.matchAll(AND_I)].flatMap(([, ...names]) => names.filter(Boolean)).map((name) => ({ name, wasThere: true })),
  ];
}
/** What you do together with someone. Not what the two of you want, plan, or used to do. */
export const WE_DID =
  "(?:(?:just|both|finally|then|also|all|\\p{Ll}+ly)\\s+)*(?!(?:used|wanted|needed|planned|hoped|called|texted|emailed|messaged|talked|decided|agreed|loved|liked|hated)\\b)(?:\\p{Ll}{2,}ed|went|saw|had|met|ate|drank|made|did|got|took|drove|ran|sat|spent|came|read|flew|won|lost|built|caught|found|left|split|sang|swam|bought|biked|rode)(?![\\p{L}'’])";
/** Where something new begins, so that "saw Dune and I had popcorn" is not about Dune and you. */
const BEGINS = "(?:^|(?<=[.!?…;:,(\\n]\\s*|\\s[-–—]\\s+|\\b(?:when|while|then|so|where|after|before|because|since|but|that|today|tonight|yesterday|morning|afternoon|evening|night)\\s+))";
/** "Watched Arrival and I cried" begins with a capital too. */
const A_NAME = "(?!(?:\\p{L}+ed|Saw|Read|Ate|Made|Had|Got|Took|Met|Went|Did|Bought|Drove|Ran|Found|Lost|Won|Left|Drank|Heard|Work|School|Dinner|Lunch|Breakfast|Brunch|Coffee|Today|Tonight|Yesterday|\\p{L}+day)\\b)\\p{Lu}\\p{Ll}+(?:\\s\\p{Lu}\\p{Ll}+)?";
/** "Sam and I watched Arrival", "me and Sarah went": whoever did it together with you. */
const AND_I = new RegExp(`${BEGINS}(?:(${A_NAME})(?:(?:,\\s+|,?\\s+(?:and|&)\\s+)(${A_NAME}))?,?\\s+(?:and|&)\\s+(?:I|me)|(?:I|[Mm]e)\\s+(?:and|&)\\s+(${A_NAME}))\\s+${WE_DID}`, "gu");
/** "Took my parents to Osteria Bella", with Mom and Dad named further on. */
const WITH_PARENTS = /\b(?:with|took|brought|hosted|visited|visiting|saw|met|invited|drove) (?:my|our|both) parents\b|\b(?:my|our) parents (?:came|visited|were here|stayed|drove|flew|took|joined|are (?:here|visiting))\b/i;
const PARENT = /(?<![\p{L}])(?:Mom|Mum|Dad|Mama|Papa)(?![\p{L}'’])/gu;
/** "Leo turned five today": whose birthday it was. */
const TURNED = /(?<![\p{L}'’])(\p{Lu}\p{Ll}+) turn(?:ed|s) (?:one|two|three|four|five|six|seven|eight|nine|ten|\p{Ll}+teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty(?:-\p{Ll}+)?|\d{1,3})\b(?!\s*(?:°|degrees|o['’]clock|pages))/gu;
/** "Little Timmy tried", "Mrs. Henderson dropped off": in capitals within a sentence, and doing something there. */
const DOING =
  /(?:(?<=\p{Ll},?\s)|(?=(?:Mrs?|Ms|Miss|Dr)\.?\s)|(?=\p{Lu}\p{Ll}+ (?:and|&) ))((?:(?:Mrs?|Ms|Miss|Dr)\.?\s+)?\p{Lu}\p{Ll}+)(?: (?:and|&) (\p{Lu}\p{Ll}+))? (?:made|brought|cooked|baked|grilled|came|hosted|joined|stopped by|dropped (?:by|off)|showed up|insisted|kept|tried|watched|hugged|laughed|cried|slept|fell|tripped|won|lost|told (?:us|(?:the|his|her|that|a|one of (?:his|her)) (?:\p{Ll}+ )?(?:story|stories|joke|jokes)))\b/gu;

/** "Ben's graduation party", "Theo's first day": whoever a day was about. */
const THEIR_DAY = new RegExp(
  `(?<![\\p{L}])(${A_NAME})['’]s?\\s+(?:\\p{Ll}+\\s+){0,2}?(?:birthday|b-?day|wedding|graduation|retirement|housewarming|christening|baptism|recital|shower|party|first|\\d+(?:st|nd|rd|th))(?![\\p{L}])`,
  "gu",
);
/** "Chloe is wearing that dress", "Nora laughing at me": something that only somebody who is there can do. */
const IN_IT = new RegExp(
  `(?<![\\p{L}'’])(${A_NAME})\\s+(?:(?:is|was|had|has|kept)\\s+)?(?:\\p{Ll}+ly\\s+)?(?:wearing|laughing|smiling|crying|dancing|sleeping|hugging|waving|pretending|sitting|standing|holding|making|eating|drinking|singing|wore|laughed|smiled|cried|danced|slept|asleep|fell|hugged|waved|held|made|brought|cooked|baked|sang|helped|came|joined|showed)(?![\\p{L}])`,
  "gu",
);

/**
 * Whoever the words about old photos name without the model saying so: people
 * from your log and your family, and names that go with something they did or
 * with a day of theirs. Most of them were there, but not all.
 */
export function overlookedIn(told: string, log: LogNames, links: readonly ExtractedLink[]): string[] {
  const known = log.people.flatMap(namesOf).flatMap((name) => [name, name.split(" ")[0] ?? ""]).filter((name) => name.length > 2).sort((a, b) => b.length - a.length).map(literally);
  const alone = (names: string, flags: string) => new RegExp(`(?<![\\p{L}'’])(${names})(?![\\p{L}'’])`, flags);
  const mine = [...(known.length > 0 ? told.matchAll(alone(known.join("|"), "gu")) : []), ...told.matchAll(alone(RELATIVE, "giu"))];
  const taken = new Set(links.flatMap(({ name }) => words(name)));
  const found: string[] = [];
  for (const [, name = ""] of [...mine, ...told.matchAll(THEIR_DAY), ...told.matchAll(IN_IT)]) {
    // "My uncle was there" gives no name.
    if (/\s\p{Ll}/u.test(name) || isCrowd(name) || onlySpokenOf(name, told) || isTheirs(name, told) || words(name).every((word) => taken.has(word))) continue;
    found.push(name.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase()));
    for (const word of words(name)) taken.add(word);
  }
  return found;
}

// ---------------------------------------------------------------------------
// How something was
// ---------------------------------------------------------------------------

const JUDGY =
  /\b(?:good|great|best|better|worst|bad|amazing|awesome|incredible|insane|unreal|fantastic|perfect|excellent|delicious|divine|gorgeous|fabulous|spectacular|terrible|tasty|yum(?:my)?|heaven(?:ly)?|bliss|love[ds]?|like[ds]?|enjoyed|hated|decent|fine|ok(?:ay)?|meh|nice|weird|gross|awful|terrible|bland|dry|cold|soggy|greasy|burnt|salty|overcooked|undercooked|spicy|rich|crispy|fresh|huge|tiny|solid|worth|overrated|overhyped|overpriced|reliable|predictable|disappoint\w*|wow|fire|killer|epic|chef['’]?s kiss|10\/10|too much cheese)\b(?!\s+(?!(?:and|but|for|as|at|too|though|tho|tbh|again|overall|to|with|it|one|lol|the|ever)\b)\p{L})/iu;

/** Whether the note says anything about how a dish or a place was: in the words right before or after its name. */
function isJudged(name: string, told: string, others: readonly string[]): boolean {
  return standsIn(told, name).some(({ before, after, next }) => {
    if (/(\p{L}+)\s+$/u.test(before) && JUDGY.test(/(\p{L}+)\s+$/u.exec(before)?.[1] ?? "")) return true;
    for (const piece of [...after.split(/[,;:.!?()]+|\s[-–—]\s/), ...next.split(/[,;:.!?()]+|\s[-–—]\s/)].filter((one) => /\p{L}/u.test(one)).slice(0, 2)) {
      if (others.some((other) => standsIn(piece, other).length > 0)) return false;
      if (JUDGY.test(piece)) return true;
    }
    return false;
  });
}

/** "I made short ribs. The ribs were incredible": spoken of again, by the last word of its name. */
function againSaid(name: string, told: string, others: readonly string[]): ExtractedLink["reaction"] {
  const own = words(dishName(name));
  const last = own.length > 1 ? (own.at(-1) ?? "") : "";
  return last.length > 3 && standsIn(told, `the ${last}`).length > 0 ? reactionSaid(`the ${last}`, told, others) : null;
}

/** How it was, in the note's own words where it says so, and otherwise what the model made of it if there is anything to go by. */
const howItWas = <T extends { name: string; reaction: ExtractedLink["reaction"] }>(one: T, told: string, others: readonly string[]): T => ({
  ...one,
  reaction: reactionSaid(one.name, told, others) ?? againSaid(one.name, told, others) ?? (one.reaction && isJudged(one.name, told, others) ? one.reaction : null),
});

/** "The cake was from Dinkel's", "Ben brought bagels from Manny's": where something came from, and not where you were. */
const CAME_FROM = /\b(?:(?:was|were|is|are|came|comes) (?:\p{L}+ly |all |both |just )?|brought\b[^.;!?]*\s)from\s+(?:the )?$/iu;
const onlyCameFrom = (place: string, told: string) => {
  const stands = standsIn(told, place);
  return stands.length > 0 && stands.every(({ before }) => CAME_FROM.test(before));
};

const PRAISE_AHEAD = /^(?:(?:some|a|an|the|my|our|really|very|so|good|great|nice|amazing|awesome|decent|classic|basic|best|incredible|perfect|delicious|weird|fancy|cheap)\s+)+(?=\p{L})/iu;
/** "A slice of", "two bowls of", "leftover". */
const PORTION = /^(?:(?:an?|the|my|some|one|two|three|four|five|six|a few|a couple of|half an?|\d+)\s+)*(?:(?:slice|piece|bowl|plate|cup|glass|mug|pint|bottle|can|scoop|bite|bit|side|order|pile|stack|handful|round|bunch)s?\s+of\s+|(?:leftover|homemade|home-made)\s+)(?:the |my |some )?(?=\p{L})/iu;
const NO_DISH = /^(?:(?:\p{L}+|\d+)[\s-]+)?(?:courses?|food|meals?|dinner|lunch|breakfast|brunch|supper|snacks?|something|everything|leftovers|appetizers?|tasting menu)$/iu;
/** "Good wine pairing" is wine, and "short ribs from the New York Times" are short ribs. */
const dishName = (name: string) => name.replace(PRAISE_AHEAD, "").replace(PORTION, "").replace(/(?<=\p{L})\s+from\s+.*$/iu, "").replace(/\s+pairing$/i, "").replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
/** Names in a note without capitals get theirs. */
export const withCapitals = (name: string) => (/\p{Lu}/u.test(name) ? name : name.replace(/(?<![\p{L}'’])\p{Ll}(?=\p{L}{2})/gu, (letter) => letter.toUpperCase()));

/** "The Overstory" where the note has it so within a sentence, even when the model left the first word out. */
function withThe(name: string, told: string): string {
  if (/^the\s/i.test(name)) return name;
  return standsIn(told, name).some(({ before }) => /[\p{Ll},]\s+The\s+$/u.test(before)) ? `The ${name}` : name;
}
/** "Radiolab about the moon trees" is Radiolab. */
const showName = (name: string) => name.replace(/^(\S.*?)\s+(?:about|on|episode|ep\.?|with)\s+.*$/iu, "$1");

const GAVE_UP = /\b(?:(?:giv(?:e|ing|en)|gave) up on|abandon(?:ed|ing)|bailed on|dnf['’]?d|quit|stopped (?:reading|watching|playing|listening to)|couldn['’]t (?:finish|get through)|didn['’]t finish)\s+(?:\p{L}+\s+){0,2}$/iu;
const FINISHED = /\b(?:finish(?:ed|ing)|got to the end of|completed)\s+(?:(?:reading|watching|listening to|playing|the last (?:chapter|episode|season) of)\s+)?(?:the |my |our )?$/iu;
const STARTED = /\b(?:start(?:ed|ing)|began)\s+(?:(?:reading|watching|listening to|playing|on)\s+)?(?:the |my |our )?$/iu;

/** How far you got with something, where the note says so right before its name. */
function progressSaid(name: string, told: string): ExtractedLink["progress"] {
  const before = standsIn(told, name).map((stand) => stand.before);
  if (before.some((words) => GAVE_UP.test(words))) return "abandoned";
  return before.some((words) => FINISHED.test(words)) ? "finished" : before.some((words) => STARTED.test(words)) ? "started" : null;
}

const NUMBERS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
const EPISODES = "(?:e|eps?\\.?|episodes?)\\s?(\\d{1,3}(?:\\s?(?:-|–|to|and|&)\\s?\\d{1,3})?)";
/** "S2", "season two", "s2e3", "season 2, episodes 3-5". */
const SEASON = new RegExp(`(?<![\\p{L}\\p{N}'’])(?:s|season\\s)(\\d{1,2}|(?<=season\\s)(?:${NUMBERS.join("|")}))(?:\\s?,?\\s?${EPISODES})?(?![\\p{L}\\p{N}])`, "iu");
const NTH_SEASON = new RegExp(`\\b(${ORDINALS.join("|")}) season\\b`, "i");
const ALONE = new RegExp(`(?<![\\p{L}\\p{N}'’])${EPISODES}(?![\\p{L}\\p{N}])`, "iu");

/** Which season and which episodes of a show, where the note says so next to its name. */
export function partSaid(name: string, told: string): Pick<ExtractedLink, "season" | "episodes"> {
  for (const { before, after, next } of standsIn(told, name)) {
    // Right after the name, or else right before it: "S2 of The Bear". The next sentence goes on about it: "Season two is weirder".
    for (const piece of [after, before.slice(-40), /^(?:the )?(?:\p{L}+ )?season\b/iu.test(next) ? next : ""]) {
      const [, number = "", episodes] = SEASON.exec(piece) ?? [];
      const nth = ORDINALS.indexOf((NTH_SEASON.exec(piece)?.[1] ?? "").toLowerCase());
      const season = number ? (Number(number) || NUMBERS.indexOf(number.toLowerCase()) + 1) : nth + 1;
      const its = episodes ?? ALONE.exec(piece)?.[1];
      if (season > 0 || its) return { season: season > 0 ? season : null, episodes: its?.replace(/\s?[–-]\s?/, "-") ?? null };
    }
  }
  return { season: null, episodes: null };
}

/** What a rating in the note is of: the film, book or game named last before it, or else the place or the dish. */
function ratedIn(told: string, links: readonly ExtractedLink[]): { name: string; reaction: ExtractedLink["reaction"] } | null {
  const rating = ratingIn(told);
  if (!rating) return null;
  const last = (some: readonly ExtractedLink[]) =>
    some
      .map(({ name }) => ({ name, at: told.toLowerCase().lastIndexOf(name.toLowerCase(), rating.at) }))
      .filter(({ at }) => at >= 0)
      .sort((a, b) => b.at - a.at)[0];
  const works = links.filter(({ workMedium }) => workMedium !== null);
  const its = last(works) ?? last(links.filter(({ role }) => role === "at" || role === "ate" || role === "drank"));
  return its ? { name: its.name, reaction: rating.reaction } : null;
}

// ---------------------------------------------------------------------------
// The whole form
// ---------------------------------------------------------------------------

const DID: Record<WorkMedium, LinkRole> = { movie: "watched", tv: "watched", book: "read", album: "listened", song: "listened", podcast: "listened", game: "played", other: "watched" };
/** "Burger joint" is where you were, and not yet what you ate. */
const IS_WHERE = /^\s+(?:joint|place|spot|restaurant|shop|truck|bar|house|town|counter)\b/i;
const COFFEE = /\bcoffee\b(?!\s+(?:shop|table|place|house|machine|beans|bar))/i;

/** "Craving tacos", "we ran out of coffee", "she wouldn't touch her wine": nothing anybody had. */
const NOT_HAD =
  /\b(?:(?:craving|in the mood for|hungry for|starving for|dreaming (?:of|about)|out of|no more|allergic to|sick of)\s+(?:some |any |a |the |good |real )*|(?:(?:would|did|could|wo|do|does)n['’]t|refused to|refuses to|never) (?:even )?(?:touch|eat|drink|order|try)\s+(?:(?:some|any|a|the|her|his|their|my|our) )?)$/i;

const HEARD: ReadonlySet<WorkMedium> = new Set(["album", "song", "podcast"]);
const LIVE = /\b(?:concerts?|gigs?|live|band|tour|encore|opener|opened for|set ?list|stage|sang|sing(?:s|ing)?|songs?|music|played|singer|venue|festival|orchestra|symphony|choir)\b/i;
/** "Watched Sinners" and "Saw Sinners tonight" are of a film, unless the note has something of a concert. */
function seenOr(what: WorkMedium, name: string, told: string, isOut: boolean): WorkMedium {
  if (!HEARD.has(what)) return what;
  const before = standsIn(told, name).map((stand) => stand.before);
  const isWatched = before.some((words) => /\b(?:re)?watch(?:ed|ing)\s+(?:the )?$/i.test(words));
  return isWatched || (!isOut && !LIVE.test(told) && before.some((words) => /\b(?:saw|seeing|went to see)\s+(?:the )?$/i.test(words))) ? "movie" : what;
}

const A_DREAM = /^\W*(?:\p{L}+\s+){0,4}(?:dream(?:t|ed)?|nightmare)\b/iu;

/** "Dana and Sam Okafor" says no more of Dana than that, unless a Dana Okafor is in your log. */
function asItStands(name: string, told: string, log: LogNames): string {
  const [first = "", ...others] = name.split(/\s+/);
  const last = others.at(-1);
  if (!last || standsIn(told, name).length > 0 || meant(name, log.people).length > 0) return name;
  return new RegExp(`(?<![\\p{L}\\p{N}])${literally(first)}(?:,\\s+\\p{Lu}\\p{L}+)*,?\\s+(?:and|&)\\s+\\p{Lu}[\\p{L}'’-]+\\s+${literally(last)}(?![\\p{L}\\p{N}])`, "iu").test(told) ? first : name;
}

/** The filled-in form as entries like those of a day, so that the rules for those go over them too. */
export function entriesOf({ entries }: ExtractedNote, told: string, log: LogNames): ExtractedEntry[] {
  // Nobody in a dream was there.
  if (A_DREAM.test(told)) return entries.slice(0, 1).map(({ title }) => ({ title, body: null, tags: [], notes: [], photos: [], links: [] }));
  const said = new Set(words(told));
  const named = entries.flatMap((entry) => entry.people);
  /** Whoever and whatever the note does not name is made up. */
  const real = <T extends { name: string }>(some: readonly T[]) => some.filter(({ name }) => isSaid(name, said));

  const made = entries.map((entry) => {
    // "Thai place off 5th St" is no more of a name than "Thai place", and "near the park" is none at all.
    const isKnown = log.places.some((known) => namesOf(known).some((name) => norm(name) === norm(entry.place?.name ?? "")));
    const isNowhere = !entry.place || onlyCameFrom(entry.place.name, told) || (!isKnown && isSortOf(entry.place.name, told)) || !isKnown && isSomewhere(entry.place.name.replace(/(?:^|\s+)(?:off|near|by|on|around|next to|in)\s+.*$/i, ""), told);
    const place = isNowhere ? null : entry.place;
    const hosts = place ? homeOf(place.name, log) : [];
    const isOut = entry.place !== null || entry.ate.length + entry.drank.length > 0;
    const people = [...entry.people.flatMap((names) => names.split(/\s*(?:,|&|\+|\band\b)\s*/)), ...hosts].map((name) => asItStands(name.trim(), told, log)).filter(Boolean);
    const [company, works] = [real([...new Set(people)].map((name) => ({ name }))), real(entry.works)];
    const there = company.filter(({ name }) => !onlySpokenOf(name, told) && !isNobody(name, told, log) && !isTheirs(name, told) && !isWhereItWas(name, told, log));
    const done = works.map((work) => ({ ...work, what: seenOr(work.what, work.name, told, entry.place !== null) })).filter(({ name, what }) => isDone(name, told, named, what));
    // "Pizza" in "Pizza Palace" was not on the table, and neither were the kids.
    const menu = place ? told.replace(new RegExp(literally(place.name), "giu"), " ") : told;
    const eaten = (some: typeof entry.ate) =>
      real(some)
        .map((dish) => (place && dish.name !== place.name ? { ...dish, name: dish.name.replace(place.name, "").replace(/^[\s(]+|[\s)]+$/g, "") } : dish))
        .filter(({ name }) => {
          const stands = standsIn(told, name);
          return words(name).length > 0 && !NO_DISH.test(name.trim()) && !words(name).some((word) => CROWD.has(word)) && (stands.length === 0 || standsIn(menu, name).length > 0) && !stands.some(({ before, after }) => IS_WHERE.test(after) || TALK_BEFORE.test(before)) && !(stands.length > 0 && stands.every(({ before }) => NOT_HAD.test(before)));
        });
    const [ate, drank] = [eaten(entry.ate), eaten(entry.drank)];
    const others = [...there, ...done, ...ate, ...drank, ...(place ? [place] : [])].map(({ name }) => name);
    const judged = <T extends { name: string; reaction: ExtractedLink["reaction"] }>(one: T) => howItWas(one, told, others.filter((name) => name !== one.name));
    const links: ExtractedLink[] = [
      ...there.map(({ name }) => ({ ...BLANK, role: "with" as const, name: withCapitals(name), medium: mediumOf(name, told, entry.how, isOut) })),
      ...(place && hosts.length === 0 ? real([place]) : []).map(judged).map((where) => ({ ...BLANK, role: "at" as const, ...where, name: withCapitals(withThe(where.name, told)) })),
      ...ate.map(judged).map((dish) => ({ ...BLANK, role: "ate" as const, ...dish, name: dishName(dish.name) })),
      ...drank.map(judged).map((drink) => ({ ...BLANK, role: "drank" as const, ...drink, name: dishName(drink.name) })),
      ...done.map(({ name, what, progress, reaction }) => ({
        ...BLANK,
        role: DID[what],
        name: withThe(what === "podcast" ? showName(name) : name, told),
        workMedium: what,
        progress: progressSaid(name, told) ?? progress,
        reaction,
        ...(DID[what] === "watched" ? partSaid(name, told) : {}),
      })),
    ];
    if (COFFEE.test(entry.title) && drank.length === 0) links.push({ ...BLANK, role: "drank", name: "Coffee" });
    // Nothing but a trailer, or a tip from someone.
    const isTalk = there.length + done.length < company.length + works.length && links.length === 0 && entry.place === null;
    return { entry: { title: entry.title, body: null, tags: [], notes: [], photos: [], links }, isTalk };
  });

  // An entry about something that only came up is none, as long as there is another to hold its words.
  const rated = ratedIn(told, made.flatMap(({ entry }) => entry.links));
  if (rated) for (const { entry } of made) entry.links = entry.links.map((link) => (link.role !== "with" && link.name === rated.name ? { ...link, reaction: rated.reaction } : link));
  const kept = made.filter(({ isTalk }) => !isTalk);
  const left = (kept.length > 0 ? kept : made.slice(0, 1)).map(({ entry }) => entry);
  const there = new Set(left.flatMap(({ links }) => links).filter(({ role }) => role === "with").flatMap(({ name }) => words(name)));
  const elsewhere = new Set(entries.flatMap(({ place, works }) => [...(place ? [place] : []), ...works]).flatMap(({ name }) => words(name)));
  for (const { name, wasThere } of seenIn(told, log)) {
    if (words(name).every((word) => there.has(word) || elsewhere.has(word)) || isCrowd(name) || onlySpokenOf(name, told)) continue;
    left[0]?.links.unshift({ ...BLANK, role: "with", name, medium: mediumOf(name, told, null, wasThere) });
    for (const word of words(name)) there.add(word);
  }
  return left;
}
