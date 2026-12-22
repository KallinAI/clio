import type { ExtractedEntry, ExtractedLink, ExtractedNote, LinkRole, SAID_MEDIA, WorkMedium } from "@clio/schema";
import { BLANK, meant, namesOf } from "./fromPhotos.ts";
import { SMALL, words } from "./match.ts";
import type { LogNames } from "./oldNote.ts";
import { reactionSaid } from "./reaction.ts";
import { isSaid } from "./reply.ts";

/**
 * What a small model gets wrong about old notes, put right from the note's own
 * words: a film that was only talked about was not watched, somebody else's
 * book was not read, and "a Thai place downtown" is no name to look up later.
 */

export const sentencesOf = (text: string) => text.split(/\n+/).flatMap((line) => line.split(/(?<=[.!?…]["”'’)]*)\s+(?=\S)/)).map((sentence) => sentence.trim()).filter(Boolean);

type Medium = (typeof SAID_MEDIA)[number];
const literally = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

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

/** Whether the note says that you did something with it, and not only that it came up. */
function isDone(name: string, told: string, people: readonly string[]): boolean {
  const all = standsIn(told, name);
  if (all.length === 0) return true;
  const capitals = (told.match(/(?<=[\p{L},]\s)\p{Lu}\p{Ll}/gu) ?? []).length > 0;
  return all.some(({ before, its, after, next }) => {
    // "Brought her lilies": where names have capitals, a title without any is none.
    if (!/[\p{Lu}\d]/u.test(its) && !/["'“‘]\s*$/.test(before) && (capitals || /\b(?:an?|some|the most)\s+(?:\p{Ll}+\s+)?$/u.test(before))) return false;
    if (DID_IT.test(next)) return true;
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
  "place spot restaurant bar cafe pub diner joint bistro bakery home house kitchen garden living dining room backyard yard balcony car train bus work office downtown uptown park beach store shop market supermarket street town city cinema theater theatre club venue gym school church lake airport hotel mall new little tiny small old fancy local nearby same usual night late quiet indie jazz thai italian chinese japanese korean indian mexican french greek vietnamese spanish burger burrito pizza pizzeria sushi taco ramen noodle coffee tapas".split(" "),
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

const NOT_THERE_BEFORE = /\b(?:(?:talk(?:ed|ing)?|gossip(?:ed)?|chat(?:ted)?|heard|news|worried|thinking) (?:about|of)|(?:gift|present|card)s? for|miss(?:ed|ing)?|recommended by|without|instead of|from)\s+(?:\p{L}+,? (?:and|&) )?$/iu;
const NOT_THERE_AFTER = /^\s*(?:(?:\w+ly |also )?(?:recommend(?:ed|s)|suggest(?:ed|s))|wasn['’]t|isn['’]t|couldn['’]t|didn['’]t (?:come|make|show)|cancel+ed|bailed|not there)\b/i;
const FROM_THEM = /\b(?:call|visit|text|message|email|letter)\s+from\s+$/i;

/** Whether the note only speaks of someone: "Chloe wasn't there", "Liam recommended Parasite". */
function onlySpokenOf(name: string, told: string): boolean {
  const stands = standsIn(told, name);
  return stands.length > 0 && stands.every(({ before, after }) => (NOT_THERE_BEFORE.test(before) && !FROM_THEM.test(before)) || NOT_THERE_AFTER.test(after));
}

const CALLED = /\b(?:call(?:ed|s)?|phoned?|rang|on the phone)\b/i;
const VIDEO = /\b(?:facetime[ds]?|zoom(?:ed)?|skyped?|video (?:call|chat))\b/i;
const WROTE = /\b(?:text(?:ed|s|ing)?|messaged|emailed|dm['’]?d)\b/i;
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

const RELATIVE = "(?:mom|mum|dad|mama|papa|grandma|grandpa|granny|nana|(?:aunt|auntie|uncle|cousin|tía|tío|grandma|grandpa)\\s+\\p{Lu}\\p{L}+)";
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
  const did = new RegExp(`(?<![\\p{L}])(${who})\\s+(?:made|brought|cooked|baked|grilled|came|visited|hosted|joined|stopped by|dropped by|showed up|was there|were there|took (?:me|us)|picked (?:me|us) up|drove)\\b`, "giu");
  return [
    ...[...told.matchAll(seen)].map(([, name = ""]) => ({ name, wasThere: false })),
    ...[...told.matchAll(did), ...told.matchAll(DOING)].flatMap(([, name = "", other]) => [name, ...(other ? [other] : [])]).map((name) => ({ name, wasThere: true })),
  ];
}
/** "Little Timmy tried", "Mrs. Henderson dropped off": in capitals within a sentence, and doing something there. */
const DOING =
  /(?:(?<=\p{Ll},?\s)|(?=(?:Mrs?|Ms|Miss|Dr)\.?\s)|(?=\p{Lu}\p{Ll}+ (?:and|&) ))((?:(?:Mrs?|Ms|Miss|Dr)\.?\s+)?\p{Lu}\p{Ll}+)(?: (?:and|&) (\p{Lu}\p{Ll}+))? (?:made|brought|cooked|baked|grilled|came|hosted|joined|stopped by|dropped (?:by|off)|showed up|insisted|kept|tried|watched|hugged|laughed|cried|slept|fell|tripped|won|lost)\b/gu;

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

/** How it was, in the note's own words where it says so, and otherwise what the model made of it if there is anything to go by. */
const howItWas = <T extends { name: string; reaction: ExtractedLink["reaction"] }>(one: T, told: string, others: readonly string[]): T => ({
  ...one,
  reaction: reactionSaid(one.name, told, others) ?? (one.reaction && isJudged(one.name, told, others) ? one.reaction : null),
});

const PRAISE_AHEAD = /^(?:(?:some|a|an|the|my|our|really|very|so|good|great|nice|amazing|awesome|decent|classic|basic|best|incredible|perfect|delicious|weird|fancy|cheap)\s+)+(?=\p{L})/iu;
/** "Good wine pairing" is wine. */
const dishName = (name: string) => name.replace(PRAISE_AHEAD, "").replace(/\s+pairing$/i, "").replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
/** Names in a note without capitals get theirs. */
const withCapitals = (name: string) => (/\p{Lu}/u.test(name) ? name : name.replace(/(?<![\p{L}'’])\p{Ll}(?=\p{L}{2})/gu, (letter) => letter.toUpperCase()));

// ---------------------------------------------------------------------------
// The whole form
// ---------------------------------------------------------------------------

const DID: Record<WorkMedium, LinkRole> = { movie: "watched", tv: "watched", book: "read", album: "listened", song: "listened", podcast: "listened", game: "played", other: "watched" };
/** "Burger joint" is where you were, and not yet what you ate. */
const IS_WHERE = /^\s+(?:joint|place|spot|restaurant|shop|truck|bar|house|town|counter)\b/i;
const COFFEE = /\bcoffee\b(?!\s+(?:shop|table|place|house|machine|beans|bar))/i;

/** The filled-in form as entries like those of a day, so that the rules for those go over them too. */
export function entriesOf({ entries }: ExtractedNote, told: string, log: LogNames): ExtractedEntry[] {
  const said = new Set(words(told));
  const named = entries.flatMap((entry) => entry.people);
  /** Whoever and whatever the note does not name is made up. */
  const real = <T extends { name: string }>(some: readonly T[]) => some.filter(({ name }) => isSaid(name, said));

  const made = entries.map((entry) => {
    // "Thai place off 5th St" is no more of a name than "Thai place", and "near the park" is none at all.
    const isNowhere = !entry.place || isSomewhere(entry.place.name.replace(/(?:^|\s+)(?:off|near|by|on|around|next to|in)\s+.*$/i, ""), told);
    const place = isNowhere ? null : entry.place;
    const hosts = place ? homeOf(place.name, log) : [];
    const isOut = entry.place !== null || entry.ate.length + entry.drank.length > 0;
    const people = [...entry.people.flatMap((names) => names.split(/\s*(?:,|&|\+|\band\b)\s*/)), ...hosts].map((name) => name.trim()).filter(Boolean);
    const [company, works] = [real([...new Set(people)].map((name) => ({ name }))), real(entry.works)];
    const there = company.filter(({ name }) => !onlySpokenOf(name, told));
    const done = works.filter(({ name }) => isDone(name, told, named));
    // "Pizza" in "Pizza Palace" was not on the table, and neither were the kids.
    const menu = place ? told.replace(new RegExp(literally(place.name), "giu"), " ") : told;
    const eaten = (some: typeof entry.ate) =>
      real(some)
        .map((dish) => (place && dish.name !== place.name ? { ...dish, name: dish.name.replace(place.name, "").replace(/^[\s(]+|[\s)]+$/g, "") } : dish))
        .filter(({ name }) => {
          const stands = standsIn(told, name);
          return words(name).length > 0 && !words(name).some((word) => CROWD.has(word)) && (stands.length === 0 || standsIn(menu, name).length > 0) && !stands.some(({ before, after }) => IS_WHERE.test(after) || TALK_BEFORE.test(before));
        });
    const [ate, drank] = [eaten(entry.ate), eaten(entry.drank)];
    const others = [...there, ...done, ...ate, ...drank, ...(place ? [place] : [])].map(({ name }) => name);
    const judged = <T extends { name: string; reaction: ExtractedLink["reaction"] }>(one: T) => howItWas(one, told, others.filter((name) => name !== one.name));
    const links: ExtractedLink[] = [
      ...there.map(({ name }) => ({ ...BLANK, role: "with" as const, name: withCapitals(name), medium: mediumOf(name, told, entry.how, isOut) })),
      ...(place && hosts.length === 0 ? real([place]) : []).map(judged).map((where) => ({ ...BLANK, role: "at" as const, ...where, name: withCapitals(where.name) })),
      ...ate.map(judged).map((dish) => ({ ...BLANK, role: "ate" as const, ...dish, name: dishName(dish.name) })),
      ...drank.map(judged).map((drink) => ({ ...BLANK, role: "drank" as const, ...drink, name: dishName(drink.name) })),
      ...done.map(({ name, what, progress, reaction }) => ({ ...BLANK, role: DID[what], name, workMedium: what, progress, reaction })),
    ];
    if (COFFEE.test(entry.title) && drank.length === 0) links.push({ ...BLANK, role: "drank", name: "Coffee" });
    // Nothing but a trailer, or a tip from someone.
    const isTalk = there.length + done.length < company.length + works.length && links.length === 0 && entry.place === null;
    return { entry: { title: entry.title, body: null, tags: [], notes: [], photos: [], links }, isTalk };
  });

  // An entry about something that only came up is none, as long as there is another to hold its words.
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
